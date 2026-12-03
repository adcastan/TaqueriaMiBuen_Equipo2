package DAO;

import Conexion.JPAUtil;
import Entidades.CambioMesa;
import Entidades.DatosEntrega;
import Entidades.DetallePedido;
import Entidades.Mesa;
import Entidades.Pedido;
import Entidades.PedidoDomicilio;
import Entidades.PedidoLocal;
import Entidades.Usuario;
import Enums.EstadoMesa;
import Enums.EstadoPedido;
import IAccesoDatos.IPedidoDAO;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;

/**
 * Acceso a datos de los pedidos y sus detalles.
 *
 * Aqui pasa lo delicado del caso de uso: varios meseros trabajan al mismo
 * tiempo sobre las mismas mesas y la misma cola de cocina. Para que nadie se
 * pise, cada operacion que cambia algo hace su trabajo dentro de UNA
 * transaccion y bloquea las filas que va a tocar siempre en el mismo orden:
 *
 * 1) la mesa, 2) el pedido, 3) el contador de turnos de la cocina.
 *
 * Es como la fila de las tortillas: si todos se forman igual, nadie se cuela y
 * nadie se queda atorado esperando al otro.
 *
 * Los errores de regla (mesa ocupada, producto ya en preparacion, etc.) se
 * avisan con IllegalStateException o IllegalArgumentException; la capa de
 * Negocio las convierte en mensajes para el usuario.
 *
 * @author Equipo 2
 */
public class PedidoDAO implements IPedidoDAO {

    private final MesaDAO mesaDAO = new MesaDAO();

    // Version corta: pedido normal, sin cuenta separada
    @Override
    public int insertarPedido(Pedido pedido) {
        return insertarPedido(pedido, false);
    }

    /**
     * Inserta un pedido nuevo con sus detalles (ronda 1) y regresa su id. Si es
     * pedido local y la mesa ya esta ocupada, se rechaza, salvo que el mesero
     * haya pedido abrir una cuenta separada (RN-01).
     */
    @Override
    public int insertarPedido(Pedido pedido, boolean cuentaSeparada) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            // El turno se aparta antes que cualquier otro proceso:
            // Asi todos los envios hacen fila en el mismo lugar y no se pueden cruzar (ERR-01)
            int turno = apartarTurnos(em, pedido.getDetalles().size());
            Mesa mesa = null;
            if (pedido instanceof PedidoLocal) {
                PedidoLocal local = (PedidoLocal) pedido;
                // Paso 1 del orden de bloqueo: la mesa. Si dos meseros pican la misma
                // mesa libre al mismo tiempo, el segundo espera aqui y luego ve que ya esta ocupada
                mesa = mesaDAO.bloquearParaActualizar(em, local.getMesa().getIdMesa());
                if (mesa == null) {
                    throw new IllegalArgumentException("No existe la mesa indicada");
                }
                // Si la mesa esta pegada a otra, los pedidos van en la principal del grupo
                if (mesa.estaUnida()) {
                    throw new IllegalStateException("La mesa " + mesa.getNumero() + " esta junto a la mesa "
                            + mesa.getMesaPrincipal().getNumero() + "; abre el pedido en esa mesa");
                }
                if (mesa.getEstado() != EstadoMesa.DISPONIBLE && !cuentaSeparada) {
                    throw new IllegalStateException("La mesa " + mesa.getNumero() + " ya esta ocupada");
                }
                // Una mesa que ya pidio la cuenta no recibe cuentas nuevas
                if (mesa.getEstado() == EstadoMesa.PENDIENTE_PAGO) {
                    throw new IllegalStateException("La mesa " + mesa.getNumero() + " ya pidio la cuenta");
                }
                local.setMesa(mesa);
            }
            LocalDateTime ahora = LocalDateTime.now();
            for (DetallePedido detalle : pedido.getDetalles()) {
                detalle.setOrdenColaPedido(turno);
                detalle.setRonda(1);
                detalle.setFechaEnvio(ahora);
                // Bebidas y cosas de cocina no van al monitor de parrilla: quedan listas (RN-08)
                detalle.marcarListoSiNoPasaPorParrilla();
                turno++;
            }
            pedido.registrarCambio(pedido.getUsuario());
            if (pedido instanceof PedidoDomicilio) {
                // Primero se guarda el pedido para que exista el id_pedido que usa datos_entrega
                PedidoDomicilio domicilio = (PedidoDomicilio) pedido;
                DatosEntrega datos = domicilio.getDatosEntrega();
                domicilio.setDatosEntrega(null);
                em.persist(domicilio);
                em.flush();
                domicilio.setDatosEntrega(datos);
                em.persist(datos);
            } else {
                em.persist(pedido);
            }
            if (mesa != null) {
                mesaDAO.recalcularEstado(em, mesa);
            }
            em.getTransaction().commit();
            return pedido.getIdPedido();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo insertar el pedido: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Agrega una ronda nueva a un pedido abierto. Primero revisa, ya con el
     * pedido bloqueado, si esa misma clave de envio ya habia llegado: si si,
     * regresa la ronda de aquella vez sin volver a insertar (asi "Reintentar"
     * nunca manda dos comandas iguales a cocina).
     */
    @Override
    public int insertarDetalles(int idPedido, List<DetallePedido> detalles, Usuario usuario, String claveEnvio) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            // Primero el turno y despues el pedido, en el mismo orden que insertarPedido (ERR-01)
            int turno = apartarTurnos(em, detalles.size());
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null) {
                throw new IllegalArgumentException("No existe el pedido " + idPedido);
            }
            if (claveEnvio != null) {
                Integer repetida = rondaPorClave(em, idPedido, claveEnvio);
                if (repetida != null) {
                    // Era un reintento: no se guarda nada y el turno apartado se regresa
                    em.getTransaction().rollback();
                    return repetida;
                }
            }
            if (pedido.getEstado() != EstadoPedido.ABIERTO) {
                throw new IllegalStateException("Solo se pueden agregar productos a un pedido abierto");
            }
            int ronda = pedido.siguienteRonda();
            LocalDateTime ahora = LocalDateTime.now();
            Usuario quien = usuario == null ? null : em.find(Usuario.class, usuario.getIdUsuario());
            for (DetallePedido detalle : detalles) {
                detalle.setOrdenColaPedido(turno);
                detalle.setRonda(ronda);
                detalle.setFechaEnvio(ahora);
                detalle.setClaveEnvio(claveEnvio);
                if (quien != null) {
                    detalle.setAgregadoPor(quien);
                }
                // Igual que en la primera ronda: lo que no es de parrilla queda listo
                detalle.marcarListoSiNoPasaPorParrilla();
                turno++;
                pedido.agregarDetalle(detalle);
                em.persist(detalle);
            }
            pedido.registrarCambio(quien);
            em.getTransaction().commit();
            return ronda;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudieron insertar los detalles: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Version que ya traian las pruebas del equipo: cada detalle sabe a que
     * pedido va. Se agrupan como una sola ronda por pedido.
     */
    @Override
    public void insertarDetalles(List<DetallePedido> detalles) {
        if (detalles == null || detalles.isEmpty()) {
            return;
        }
        int idPedido = detalles.get(0).getPedido().getIdPedido();
        insertarDetalles(idPedido, detalles, null, null);
    }

    // Pregunta si una clave de envio ya llego antes y que ronda le toco
    @Override
    public Integer buscarRondaPorClave(int idPedido, String claveEnvio) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return rondaPorClave(em, idPedido, claveEnvio);
        } finally {
            em.close();
        }
    }

    // Busca el pedido que se creo con esa clave; si existe, el envio era un reintento
    @Override
    public Pedido buscarPorClaveCreacion(String claveCreacion) {
        if (claveCreacion == null) {
            return null;
        }
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Pedido> lista = em.createQuery(
                    "SELECT p FROM Pedido p WHERE p.claveCreacion = :clave", Pedido.class)
                    .setParameter("clave", claveCreacion)
                    .getResultList();
            if (lista.isEmpty()) {
                return null;
            }
            cargarDetalles(lista.get(0));
            return lista.get(0);
        } finally {
            em.close();
        }
    }

    // Turno que le tocaria al siguiente producto (solo para consultar, no aparta nada)
    @Override
    public int siguienteOrdenCola() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return siguienteOrdenCola(em);
        } finally {
            em.close();
        }
    }

    // Pedido con sus detalles y extras ya cargados; null si no existe
    @Override
    public Pedido buscarPorId(int idPedido) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            Pedido pedido = em.find(Pedido.class, idPedido);
            if (pedido != null) {
                cargarDetalles(pedido);
            }
            return pedido;
        } finally {
            em.close();
        }
    }

    /**
     * Pedido activo de una mesa. Si la mesa tiene cuentas separadas se regresa
     * la mas nueva; para ver todas se usa listarActivosPorMesa.
     */
    @Override
    public Pedido buscarActivoPorMesa(int idMesa) {
        List<Pedido> lista = listarActivosPorMesa(idMesa);
        return lista.isEmpty() ? null : lista.get(lista.size() - 1);
    }

    /**
     * Todas las cuentas vivas de una mesa (abiertas o por cobrar), de la mas
     * vieja a la mas nueva. Si la mesa esta junto a otra, se buscan en la mesa
     * principal del grupo, que es donde viven los pedidos (RN-13 y RN-14).
     */
    @Override
    public List<Pedido> listarActivosPorMesa(int idMesa) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            Mesa mesa = em.find(Mesa.class, idMesa);
            if (mesa == null) {
                return new ArrayList<>();
            }
            int idPrincipal = mesa.estaUnida() ? mesa.getMesaPrincipal().getIdMesa() : idMesa;
            List<Pedido> lista = em.createQuery(
                    "SELECT p FROM PedidoLocal p WHERE p.mesa.idMesa = :idMesa "
                    + "AND p.estado IN (:abierto, :porCobrar) ORDER BY p.fechaApertura", Pedido.class)
                    .setParameter("idMesa", idPrincipal)
                    .setParameter("abierto", EstadoPedido.ABIERTO)
                    .setParameter("porCobrar", EstadoPedido.POR_COBRAR)
                    .getResultList();
            for (Pedido pedido : lista) {
                cargarDetalles(pedido);
            }
            return lista;
        } finally {
            em.close();
        }
    }

    /**
     * Pasa una cuenta de una mesa a otra (RN-12). Se mueve TODO: productos,
     * rondas y lo que esta en la parrilla (el monitor lee la mesa del pedido,
     * asi que en el siguiente refresco ya sale con la mesa nueva).
     *
     * Reglas: - el pedido tiene que ser local y seguir vivo (abierto o por
     * cobrar); - la mesa destino tiene que estar libre y sola (no pegada a
     * otra); - si la mesa de origen es parte de un grupo, primero se separan
     * las mesas.
     *
     * Para no trabarse con otro mesero se bloquean las dos mesas en orden de id
     * (la menor primero) y despues el pedido, igual que en todo el DAO.
     */
    @Override
    public Pedido cambiarMesa(int idPedido, int idMesaDestino, Usuario usuario) {
        Integer idOrigen = mesaDAO.idMesaDelPedido(idPedido);
        if (idOrigen == null) {
            throw new IllegalArgumentException("Solo los pedidos para comer aqui tienen mesa");
        }
        if (idOrigen == idMesaDestino) {
            throw new IllegalArgumentException("El pedido ya esta en esa mesa");
        }
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            // Orden fijo de bloqueo: primero la mesa con el id mas chico
            int primera = Math.min(idOrigen, idMesaDestino);
            int segunda = Math.max(idOrigen, idMesaDestino);
            Mesa m1 = mesaDAO.bloquearParaActualizar(em, primera);
            Mesa m2 = mesaDAO.bloquearParaActualizar(em, segunda);
            if (m1 == null || m2 == null) {
                throw new IllegalArgumentException("No existe la mesa indicada");
            }
            Mesa origen = m1.getIdMesa() == idOrigen ? m1 : m2;
            Mesa destino = m1.getIdMesa() == idOrigen ? m2 : m1;
            if (!destino.estaDisponible() || destino.estaUnida()) {
                throw new IllegalStateException("La mesa " + destino.getNumero() + " no esta libre");
            }
            if (mesaDAO.tieneMesasUnidas(em, origen.getIdMesa())) {
                throw new IllegalStateException("La mesa " + origen.getNumero()
                        + " esta junto a otras mesas; separalas antes de cambiar la cuenta");
            }
            PedidoLocal pedido = em.find(PedidoLocal.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null) {
                throw new IllegalArgumentException("No existe el pedido " + idPedido);
            }
            if (!pedido.getMesa().getIdMesa().equals(origen.getIdMesa())) {
                throw new IllegalStateException("El pedido cambio de mesa mientras se procesaba; intenta de nuevo");
            }
            if (pedido.getEstado() != EstadoPedido.ABIERTO && pedido.getEstado() != EstadoPedido.POR_COBRAR) {
                throw new IllegalStateException("El pedido ya no esta activo");
            }
            Usuario quien = usuarioEn(em, usuario);
            pedido.setMesa(destino);
            pedido.registrarCambio(quien);
            // Queda en la bitacora de donde a donde se paso, quien y cuando
            if (quien != null) {
                em.persist(new CambioMesa(pedido, origen, destino, quien));
            }
            // Las dos mesas se vuelven a pintar con la misma regla de siempre
            mesaDAO.recalcularEstado(em, origen);
            mesaDAO.recalcularEstado(em, destino);
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cambiar de mesa: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Cambia el estado del pedido a mano, con el pedido bloqueado mientras tanto
    @Override
    public void actualizarEstado(int idPedido, EstadoPedido estado) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            pedido.setEstado(estado);
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo actualizar el pedido: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Cambia cuantas piezas lleva un producto. Solo si sigue en cola y el
     * pedido sigue abierto; si el cocinero ya lo empezo, la entidad lo rechaza.
     */
    @Override
    public Pedido cambiarCantidad(int idPedido, int idDetalle, BigDecimal cantidad, Usuario usuario) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Pedido pedido = pedidoAbiertoBloqueado(em, idPedido);
            DetallePedido detalle = detalleDelPedido(em, pedido, idDetalle);
            detalle.cambiarCantidad(cantidad);
            pedido.registrarCambio(usuarioEn(em, usuario));
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cambiar la cantidad: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Quita un producto que sigue en cola. No se borra de la base: queda como
     * CANCELADO con su motivo, y como el monitor de cocina solo muestra los
     * pendientes, desaparece de la pantalla de cocina en el siguiente refresco.
     */
    @Override
    public Pedido quitarDetalle(int idPedido, int idDetalle, String motivo, Usuario usuario) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Pedido pedido = pedidoAbiertoBloqueado(em, idPedido);
            DetallePedido detalle = detalleDelPedido(em, pedido, idDetalle);
            if (!detalle.sePuedeModificar()) {
                throw new IllegalStateException("Este producto ya se esta preparando y no se puede modificar");
            }
            Usuario quien = usuarioEn(em, usuario);
            detalle.cancelar(motivo, quien == null ? null : quien.getNombre());
            pedido.registrarCambio(quien);
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo quitar el producto: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Cancela un producto que ya se esta preparando o ya esta listo. Esto solo
     * lo puede autorizar un cajero (eso lo revisa Negocio antes de llamar
     * aqui).
     */
    @Override
    public Pedido cancelarDetalle(int idPedido, int idDetalle, String motivo, String autorizadoPor, Usuario usuario) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Pedido pedido = pedidoAbiertoBloqueado(em, idPedido);
            DetallePedido detalle = detalleDelPedido(em, pedido, idDetalle);
            detalle.cancelar(motivo, autorizadoPor);
            pedido.registrarCambio(usuarioEn(em, usuario));
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cancelar el producto: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Version corta sin usuario, la usan las pruebas del equipo
    @Override
    public Pedido cerrarPedido(int idPedido) {
        return cerrarPedido(idPedido, null);
    }

    /**
     * El cliente pidio la cuenta: se congela el total, el pedido queda
     * POR_COBRAR y la mesa se recalcula (si ya no le queda nada abierto se pone
     * en ambar).
     */
    @Override
    public Pedido cerrarPedido(int idPedido, Usuario usuario) {
        Integer idMesa = mesaDAO.idMesaDelPedido(idPedido);
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Mesa mesa = idMesa == null ? null : mesaDAO.bloquearParaActualizar(em, idMesa);
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null) {
                throw new IllegalArgumentException("No existe el pedido " + idPedido);
            }
            Mesa mesaReal = mesa;
            if (pedido instanceof PedidoLocal) {
                Integer idMesaReal = ((PedidoLocal) pedido).getMesa().getIdMesa();
                if (idMesaReal != null && !idMesaReal.equals(idMesa)) {
                    mesaReal = mesaDAO.bloquearParaActualizar(em, idMesaReal);
                }
            }
            pedido.cerrar();
            // Comedor: si la mesa ya pidio la cuenta, ya terminaron de comer y se limpia del KDS antes del cobro
            if (pedido instanceof PedidoLocal) {
                for (DetallePedido d : pedido.getDetalles()) {
                    if (d.getProducto() != null && d.getProducto().isPasaPorParrilla() && d.estaPendienteEnCocina()) {
                        d.marcarListo();
                    }
                }
            }
            pedido.registrarCambio(usuarioEn(em, usuario));
            if (mesa != null) {
                mesaDAO.recalcularEstado(em, mesa);
            }
            if (mesaReal != null && (mesa == null || !mesaReal.getIdMesa().equals(mesa.getIdMesa()))) {
                mesaDAO.recalcularEstado(em, mesaReal);
            }
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cerrar el pedido: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Reabre una cuenta POR_COBRAR para devolverla a ABIERTO y recalcula el
     * estado de la mesa (vuelve a ocupada).
     */
    @Override
    public Pedido reabrirPedido(int idPedido, Usuario modifico) {
        Integer idMesa = mesaDAO.idMesaDelPedido(idPedido);
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Mesa mesa = idMesa == null ? null : mesaDAO.bloquearParaActualizar(em, idMesa);
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null) {
                throw new IllegalArgumentException("No existe el pedido " + idPedido);
            }
            Mesa mesaReal = mesa;
            if (pedido instanceof PedidoLocal) {
                Integer idMesaReal = ((PedidoLocal) pedido).getMesa().getIdMesa();
                if (idMesaReal != null && !idMesaReal.equals(idMesa)) {
                    mesaReal = mesaDAO.bloquearParaActualizar(em, idMesaReal);
                }
            }
            pedido.reabrir();
            pedido.registrarCambio(usuarioEn(em, modifico));
            if (mesa != null) {
                mesaDAO.recalcularEstado(em, mesa);
            }
            if (mesaReal != null && (mesa == null || !mesaReal.getIdMesa().equals(mesa.getIdMesa()))) {
                mesaDAO.recalcularEstado(em, mesaReal);
            }
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo reabrir el pedido: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    /**
     * Marca como LISTO todos los detalles pendientes en cocina del pedido
     * para limpiar la comanda del KDS al recoger los platos en barra.
     */
    @Override
    public Pedido marcarEntregadoCocina(int idPedido, Usuario usuario) {
        Integer idMesa = mesaDAO.idMesaDelPedido(idPedido);
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            if (idMesa != null) {
                mesaDAO.bloquearParaActualizar(em, idMesa);
            }
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null) {
                throw new IllegalArgumentException("No existe el pedido " + idPedido);
            }
            if (pedido instanceof PedidoLocal) {
                Integer idMesaReal = ((PedidoLocal) pedido).getMesa().getIdMesa();
                if (idMesaReal != null && !idMesaReal.equals(idMesa)) {
                    mesaDAO.bloquearParaActualizar(em, idMesaReal);
                }
            }
            if (pedido.getEstado() == EstadoPedido.CANCELADO) {
                throw new IllegalStateException("El pedido esta cancelado");
            }
            for (DetallePedido d : pedido.getDetalles()) {
                if (d.estaPendienteEnCocina()) {
                    d.marcarListo();
                }
            }
            pedido.registrarCambio(usuarioEn(em, usuario));
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo marcar como entregado en cocina: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Version corta sin usuario, la usan las pruebas del equipo
    @Override
    public Pedido cancelarPedido(int idPedido, String motivo, String autorizadaPor) {
        return cancelarPedido(idPedido, motivo, autorizadaPor, null);
    }

    /**
     * Cancela el pedido completo: se guarda el motivo y quien autorizo, se
     * sacan de cocina los productos que no estaban listos y la mesa se
     * recalcula. Nunca se borra nada.
     */
    @Override
    public Pedido cancelarPedido(int idPedido, String motivo, String autorizadaPor, Usuario usuario) {
        Integer idMesa = mesaDAO.idMesaDelPedido(idPedido);
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Mesa mesa = idMesa == null ? null : mesaDAO.bloquearParaActualizar(em, idMesa);
            Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null) {
                throw new IllegalArgumentException("No existe el pedido " + idPedido);
            }
            Mesa mesaReal = mesa;
            if (pedido instanceof PedidoLocal) {
                Integer idMesaReal = ((PedidoLocal) pedido).getMesa().getIdMesa();
                if (idMesaReal != null && !idMesaReal.equals(idMesa)) {
                    mesaReal = mesaDAO.bloquearParaActualizar(em, idMesaReal);
                }
            }
            pedido.cancelar(motivo, autorizadaPor);
            pedido.registrarCambio(usuarioEn(em, usuario));
            em.persist(pedido.getCancelacion());
            if (mesa != null) {
                mesaDAO.recalcularEstado(em, mesa);
            }
            if (mesaReal != null && (mesa == null || !mesaReal.getIdMesa().equals(mesa.getIdMesa()))) {
                mesaDAO.recalcularEstado(em, mesaReal);
            }
            em.getTransaction().commit();
            cargarDetalles(pedido);
            return pedido;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cancelar el pedido: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Pedidos que siguen vivos (abiertos o por cobrar), del mas viejo al mas nuevo
    @Override
    public List<Pedido> listarActivos() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Pedido> pedidos = em.createQuery(
                    "SELECT p FROM Pedido p WHERE p.estado IN (:abierto, :porCobrar) ORDER BY p.fechaApertura",
                    Pedido.class)
                    .setParameter("abierto", EstadoPedido.ABIERTO)
                    .setParameter("porCobrar", EstadoPedido.POR_COBRAR)
                    .getResultList();
            for (Pedido pedido : pedidos) {
                cargarDetalles(pedido);
            }
            return pedidos;
        } finally {
            em.close();
        }
    }

    // Pedidos que ya pidieron la cuenta; es la lista que ve el cajero
    @Override
    public List<Pedido> listarPorCobrar() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Pedido> pedidos = em.createQuery(
                    "SELECT p FROM Pedido p WHERE p.estado = :porCobrar ORDER BY p.fechaApertura", Pedido.class)
                    .setParameter("porCobrar", EstadoPedido.POR_COBRAR)
                    .getResultList();
            for (Pedido pedido : pedidos) {
                cargarDetalles(pedido);
            }
            return pedidos;
        } finally {
            em.close();
        }
    }

    // Pedidos abiertos entre dos fechas, con todo cargado, para los reportes
    @Override
    public List<Pedido> listarPorPeriodo(LocalDateTime inicio, LocalDateTime fin) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Pedido> pedidos = em.createQuery(
                    "SELECT p FROM Pedido p WHERE p.fechaApertura >= :inicio AND p.fechaApertura < :fin ORDER BY p.fechaApertura", Pedido.class)
                    .setParameter("inicio", inicio)
                    .setParameter("fin", fin)
                    .getResultList();
            for (Pedido pedido : pedidos) {
                cargarDetalles(pedido);
            }
            return pedidos;
        } finally {
            em.close();
        }
    }

    /**
     * Siguiente turno de la cocina, dentro de la transaccion que ya esta
     * abierta. El "FOR UPDATE" es el truco: aparta el ultimo turno hasta que
     * termine la transaccion, asi si dos meseros mandan al mismo tiempo, el
     * segundo espera su turno (literal) y nunca salen dos comandas con el mismo
     * numero.
     */
    private int siguienteOrdenCola(EntityManager em) {
        Object ultimo = em.createNativeQuery(
                "SELECT COALESCE(MAX(orden_cola_pedido), 0) FROM detalle_pedido")
                .getSingleResult();
        return ((Number) ultimo).intValue() + 1;
    }

    // Busca, dentro de la transaccion abierta, la ronda que se guardo con esa clave
    private Integer rondaPorClave(EntityManager em, int idPedido, String claveEnvio) {
        List<Integer> rondas = em.createQuery(
                "SELECT d.ronda FROM DetallePedido d WHERE d.pedido.idPedido = :id AND d.claveEnvio = :clave",
                Integer.class)
                .setParameter("id", idPedido)
                .setParameter("clave", claveEnvio)
                .setMaxResults(1)
                .getResultList();
        return rondas.isEmpty() ? null : rondas.get(0);
    }

    // Bloquea el pedido y revisa que siga abierto; un pedido por cobrar ya no se toca (RN-04)
    private Pedido pedidoAbiertoBloqueado(EntityManager em, int idPedido) {
        Pedido pedido = em.find(Pedido.class, idPedido, LockModeType.PESSIMISTIC_WRITE);
        if (pedido == null) {
            throw new IllegalArgumentException("No existe el pedido " + idPedido);
        }
        if (pedido.getEstado() != EstadoPedido.ABIERTO) {
            throw new IllegalStateException("El pedido ya no esta abierto, no se puede modificar");
        }
        return pedido;
    }

    // Busca el producto dentro de ESE pedido; asi nadie puede mover un producto de otra mesa
    private DetallePedido detalleDelPedido(EntityManager em, Pedido pedido, int idDetalle) {
        DetallePedido detalle = em.find(DetallePedido.class, idDetalle, LockModeType.PESSIMISTIC_WRITE);
        if (detalle == null || !detalle.getPedido().getIdPedido().equals(pedido.getIdPedido())) {
            throw new IllegalArgumentException("Ese producto no pertenece al pedido");
        }
        return detalle;
    }

    // El usuario de la sesion viene "suelto"; aqui lo traemos a esta transaccion
    private Usuario usuarioEn(EntityManager em, Usuario usuario) {
        if (usuario == null || usuario.getIdUsuario() == null) {
            return null;
        }
        return em.find(Usuario.class, usuario.getIdUsuario());
    }

    // Lee detalles y extras antes de cerrar el EntityManager para usarlos despues
    private void cargarDetalles(Pedido pedido) {
        for (DetallePedido detalle : pedido.getDetalles()) {
            detalle.getExtras().size();
            if (detalle.getAgregadoPor() != null) {
                detalle.getAgregadoPor().getNombre();
            }
        }
        if (pedido.getUsuarioModifico() != null) {
            pedido.getUsuarioModifico().getNombre();
        }
    }

    /**
     * Aparta los turnos de cocina que va a usar este envio y regresa el
     * primero. Antes se sacaba el MAX de detalle_pedido con FOR UPDATE, pero
     * ese candado cae en el "hueco" al final de la tabla y dos meseros lo
     * podian tener al mismo tiempo, asi que chocaban (deadlock, ERR-01). Ahora
     * el ultimo turno vive en un solo renglon de configuracion: el segundo
     * mesero espera a que el primero termine y luego toma el que sigue.
     */
    private int apartarTurnos(EntityManager em, int cuantos) {
        List<?> fila = em.createNativeQuery(
                "SELECT valor FROM configuracion WHERE clave = 'ULTIMO_TURNO_COCINA' FOR UPDATE")
                .getResultList();
        int ultimo;
        if (fila.isEmpty()) {
            // Si la base no trae el renglon se arranca desde el turno mas alto que ya existe
            ultimo = siguienteOrdenCola(em) - 1;
            em.createNativeQuery("INSERT INTO configuracion (clave, valor) VALUES ('ULTIMO_TURNO_COCINA', ?)")
                    .setParameter(1, String.valueOf(ultimo + cuantos))
                    .executeUpdate();
        } else {
            ultimo = Math.max(Integer.parseInt(fila.get(0).toString()), siguienteOrdenCola(em) - 1);
            em.createNativeQuery("UPDATE configuracion SET valor = ? WHERE clave = 'ULTIMO_TURNO_COCINA'")
                    .setParameter(1, String.valueOf(ultimo + cuantos))
                    .executeUpdate();
        }
        return ultimo + 1;
    }
}
