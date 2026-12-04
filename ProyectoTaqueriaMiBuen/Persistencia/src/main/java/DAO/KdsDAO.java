package DAO;

import Conexion.JPAUtil;
import Enums.EstadoPedido;
import Enums.EstadoPreparacion;
import jakarta.persistence.LockModeType;
import Entidades.DetallePedido;
import Entidades.Pedido;
import Entidades.PedidoLocal;
import IAccesoDatos.IKdsDAO;
import jakarta.persistence.EntityManager;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Consultas del monitor de cocina sobre la cola de detalles.
 *
 * @author Equipo 2
 */
public class KdsDAO implements IKdsDAO{

    /**
     * Detalles que faltan por preparar en orden de llegada: los que estan en
     * cola y los que ya se estan haciendo. Lo listo y lo cancelado ya no se
     * muestra, por eso cuando el mesero quita algo desaparece solito de cocina.
     */
    @Override
    public List<DetallePedido> consultarPendientes() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            LocalDateTime limitePagado = LocalDateTime.now().minusHours(4);
            List<DetallePedido> pendientes = em.createQuery(
                    "SELECT d FROM DetallePedido d "
                    + "WHERE d.estadoPreparacion IN (:pendiente, :enPreparacion) "
                    + "AND d.pedido.estado <> :cancelado "
                    + "ORDER BY d.ordenColaPedido", DetallePedido.class)
                    .setParameter("pendiente", EstadoPreparacion.PENDIENTE)
                    .setParameter("enPreparacion", EstadoPreparacion.EN_PREPARACION)
                    .setParameter("cancelado", EstadoPedido.CANCELADO)
                    .getResultList();
            List<DetallePedido> resultado = new ArrayList<>();
            for (DetallePedido detalle : pendientes) {
                Pedido pedido = detalle.getPedido();
                if (pedido.getEstado() == EstadoPedido.PAGADO) {
                    if (pedido instanceof PedidoLocal) {
                        continue;
                    }
                    if (pedido.getFechaApertura() != null
                            && pedido.getFechaApertura().isBefore(limitePagado)) {
                        continue;
                    }
                }
                detalle.getExtras().size();
                resultado.add(detalle);
            }
            return resultado;
        } finally {
            em.close();
        }
    }

    // Atajo que ya usaban las pantallas: es lo mismo que cambiar el estado a LISTO
    @Override
    public void marcarListo(int idDetalle) {
        cambiarEstado(idDetalle, EstadoPreparacion.LISTO);
    }

    /**
     * Avanza un producto en la cocina: de la cola a "en preparacion", o a
     * "listo". El renglon se bloquea mientras se cambia, por si el mesero lo
     * esta quitando justo en ese segundo; el que llegue segundo se entera de
     * que el producto ya cambio.
     */
    @Override
    public void cambiarEstado(int idDetalle, EstadoPreparacion nuevo) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            DetallePedido detalle = em.find(DetallePedido.class, idDetalle, LockModeType.PESSIMISTIC_WRITE);
            if (detalle == null) {
                throw new IllegalArgumentException("No existe el producto " + idDetalle + " en la cola");
            }
            if (detalle.getPedido().getEstado() == EstadoPedido.CANCELADO
                    || detalle.getEstadoPreparacion() == EstadoPreparacion.CANCELADO) {
                throw new IllegalStateException("Ese producto fue cancelado, ya no se prepara");
            }
            if (nuevo == EstadoPreparacion.EN_PREPARACION) {
                detalle.iniciarPreparacion();
            } else if (nuevo == EstadoPreparacion.LISTO) {
                detalle.marcarListo();
            } else {
                throw new IllegalArgumentException("Desde cocina solo se marca en preparacion o listo");
            }
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cambiar el estado: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Avanza TODA una comanda (los productos de un pedido que llegaron en la
     * misma ronda) de un solo toque: "Empezar comanda" o "Comanda lista".
     * Todo va en una sola transaccion con el pedido bloqueado, asi no se cruza
     * con un mesero que este quitando algo en ese momento. Los productos que
     * ya estaban listos o cancelados se saltan. Regresa cuantos cambio.
     */
    @Override
    public int cambiarEstadoComanda(int idPedido, int ronda, EstadoPreparacion nuevo) {
        if (nuevo != EstadoPreparacion.EN_PREPARACION && nuevo != EstadoPreparacion.LISTO) {
            throw new IllegalArgumentException("Desde cocina solo se marca en preparacion o listo");
        }
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null || pedido.getEstado() == EstadoPedido.CANCELADO) {
                throw new IllegalStateException("Esa comanda ya no existe o se cancelo");
            }
            int cambiados = 0;
            for (DetallePedido d : pedido.getDetalles()) {
                if (d.getRonda() != ronda) {
                    continue;
                }
                // Empezar: solo lo que sigue en cola. Lista: todo lo que falta (en cola o preparandose)
                if (nuevo == EstadoPreparacion.EN_PREPARACION && d.getEstadoPreparacion() == EstadoPreparacion.PENDIENTE) {
                    d.iniciarPreparacion();
                    cambiados++;
                } else if (nuevo == EstadoPreparacion.LISTO && d.estaPendienteEnCocina()) {
                    d.marcarListo();
                    cambiados++;
                }
            }
            if (cambiados == 0) {
                throw new IllegalStateException("Esa comanda ya no existe o se cancelo");
            }
            em.getTransaction().commit();
            return cambiados;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cambiar la comanda: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Regresa un detalle LISTO que pasa por parrilla a EN_PREPARACION para
     * deshacer un toque accidental. No aplica si el pedido fue cancelado o si
     * es comedor ya pagado.
     */
    @Override
    public void deshacerDetalle(int idDetalle) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            DetallePedido detalle = em.find(DetallePedido.class, idDetalle, LockModeType.PESSIMISTIC_WRITE);
            if (detalle == null) {
                throw new IllegalArgumentException("No existe el producto " + idDetalle + " en la cola");
            }
            Pedido pedido = detalle.getPedido();
            if (pedido.getEstado() == EstadoPedido.CANCELADO
                    || detalle.getEstadoPreparacion() == EstadoPreparacion.CANCELADO) {
                throw new IllegalStateException("Ese producto fue cancelado, no se puede regresar a parrilla");
            }
            if (pedido instanceof PedidoLocal && pedido.getEstado() == EstadoPedido.PAGADO) {
                throw new IllegalStateException("La cuenta de esa mesa ya fue pagada");
            }
            if (detalle.getProducto() == null || !detalle.getProducto().isPasaPorParrilla()) {
                throw new IllegalStateException("Ese producto no pasa por parrilla");
            }
            if (detalle.getEstadoPreparacion() != EstadoPreparacion.LISTO) {
                throw new IllegalStateException("Solo se puede deshacer un producto marcado como listo");
            }
            detalle.regresarAParrilla();
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo deshacer el detalle: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Regresa a EN_PREPARACION todos los detalles LISTO que pasan por parrilla
     * de una comanda (pedido + ronda). Regresa cuantos productos se regresaron.
     */
    @Override
    public int deshacerComanda(int idPedido, int ronda) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null || pedido.getEstado() == EstadoPedido.CANCELADO) {
                throw new IllegalStateException("Esa comanda ya no existe o se cancelo");
            }
            if (pedido instanceof PedidoLocal && pedido.getEstado() == EstadoPedido.PAGADO) {
                throw new IllegalStateException("La cuenta de esa mesa ya fue pagada");
            }
            int cambiados = 0;
            for (DetallePedido d : pedido.getDetalles()) {
                if (d.getRonda() != ronda) {
                    continue;
                }
                if (d.getEstadoPreparacion() == EstadoPreparacion.LISTO
                        && d.getProducto() != null
                        && d.getProducto().isPasaPorParrilla()) {
                    d.regresarAParrilla();
                    cambiados++;
                }
            }
            if (cambiados == 0) {
                throw new IllegalStateException("No hay productos de parrilla listos para deshacer en esa comanda");
            }
            em.getTransaction().commit();
            return cambiados;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo deshacer la comanda: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Anota la hora en que la pantalla de cocina pidio su cola; asi sabemos que sigue prendida
    @Override
    public void registrarLatido(int idTerminal) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            em.createNativeQuery("UPDATE terminal_kds SET ultimo_latido = NOW() WHERE id_terminal = ?1")
                    .setParameter(1, idTerminal)
                    .executeUpdate();
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo registrar el latido: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Segundos desde la ultima conexión de cualquier terminal.
     * Regresa -1 si ninguna terminal se ha conectado.
     */
    @Override
    public int segundosDesdeUltimoLatido() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            Object resultado = em.createNativeQuery(
                    "SELECT TIMESTAMPDIFF(SECOND, MAX(ultimo_latido), NOW()) FROM terminal_kds")
                    .getSingleResult();
            if (resultado == null) {
                return -1;
            }
            return ((Number) resultado).intValue();
        } finally {
            em.close();
        }
    }
}
