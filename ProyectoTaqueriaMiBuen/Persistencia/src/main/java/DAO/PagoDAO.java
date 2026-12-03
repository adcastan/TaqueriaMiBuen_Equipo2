package DAO;

import Conexion.JPAUtil;
import Entidades.Caja;
import Entidades.DetallePedido;
import Entidades.Mesa;
import Entidades.Pago;
import Entidades.Pedido;
import Entidades.PedidoLocal;
import Entidades.Usuario;
import Enums.EstadoPedido;
import Enums.MetodoPago;
import IAccesoDatos.IPagoDAO;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;

/**
 * Acceso a datos de los pagos.
 *
 * @author Equipo 2
 */
public class PagoDAO implements IPagoDAO {

    private final MesaDAO mesaDAO = new MesaDAO();

    /**
     * Todo va en una transaccion: si algo falla no queda un pago sin pedido
     * pagado ni una mesa liberada sin cobrar. 
     * El pedido se bloquea para que dos cajeros no lo cobren al mismo tiempo.
     */
    @Override
    public Pago registrarPago(Pago pago) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            // Mismo orden de bloqueo que en PedidoDAO: primero la mesa, luego el pedido
            Integer idMesa = mesaDAO.idMesaDelPedido(pago.getPedido().getIdPedido());
            em.getTransaction().begin();
            Mesa mesa = idMesa == null ? null : mesaDAO.bloquearParaActualizar(em, idMesa);
            Pedido pedido = em.find(Pedido.class, pago.getPedido().getIdPedido(), LockModeType.PESSIMISTIC_WRITE);
            if (pedido == null) {
                throw new IllegalArgumentException("No existe el pedido " + pago.getPedido().getIdPedido());
            }
            Mesa mesaReal = mesa;
            if (pedido instanceof PedidoLocal) {
                Integer idMesaReal = ((PedidoLocal) pedido).getMesa().getIdMesa();
                if (idMesaReal != null && !idMesaReal.equals(idMesa)) {
                    mesaReal = mesaDAO.bloquearParaActualizar(em, idMesaReal);
                }
            }
            if (pedido.getEstado() != EstadoPedido.POR_COBRAR) {
                throw new IllegalStateException("Solo se puede cobrar un pedido por cobrar");
            }
            pedido.setEstado(EstadoPedido.PAGADO);
            // Comedor: si ya comieron y pagaron, lo que quedara pendiente en cocina se cierra para no dejar comandas zombi
            // Para llevar / Domicilio se pagan antes de cocinar, por eso esos NO se marcan listos aqui
            if (pedido instanceof PedidoLocal) {
                for (DetallePedido d : pedido.getDetalles()) {
                    if (d.estaPendienteEnCocina()) {
                        d.marcarListo();
                    }
                }
            }
            pago.setPedido(pedido);
            // Lo de las apps no pasa por caja, por eso la caja puede venir vacia
            if (pago.getCaja() != null) {
                Caja caja = em.find(Caja.class, pago.getCaja().getIdCaja(), LockModeType.PESSIMISTIC_READ);
                if (caja == null || !caja.isAbierta()) {
                    throw new IllegalStateException("La caja ya fue cerrada");
                }
                pago.setCaja(caja);
            }
            pago.setUsuario(em.find(Usuario.class, pago.getUsuario().getIdUsuario()));
            em.persist(pago);

            // La mesa se recalcula con la misma regla de siempre: si le quedan
            // otras cuentas sigue ocupada o en ambar, si no, vuelve a verde
            if (mesa != null) {
                mesaDAO.recalcularEstado(em, mesa);
            }
            if (mesaReal != null && (mesa == null || !mesaReal.getIdMesa().equals(mesa.getIdMesa()))) {
                mesaDAO.recalcularEstado(em, mesaReal);
            }
            em.getTransaction().commit();
            return pago;
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo registrar el pago: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // El pago de un pedido, o null si todavia no se cobra
    @Override
    public Pago buscarPorPedido(int idPedido) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Pago> lista = em.createQuery(
                    "SELECT p FROM Pago p WHERE p.pedido.idPedido = :idPedido", Pago.class)
                    .setParameter("idPedido", idPedido)
                    .getResultList();
            return lista.isEmpty() ? null : lista.get(0);
        } finally {
            em.close();
        }
    }

    // Todos los pagos que entraron a una caja, en orden de hora
    @Override
    public List<Pago> listarPorCaja(int idCaja) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return em.createQuery(
                    "SELECT p FROM Pago p WHERE p.caja.idCaja = :idCaja ORDER BY p.fecha", Pago.class)
                    .setParameter("idCaja", idCaja)
                    .getResultList();
        } finally {
            em.close();
        }
    }

    // Cuanto se cobro en una caja con un metodo (efectivo, tarjeta o transferencia); sirve para el corte
    @Override
    public BigDecimal totalPorMetodo(int idCaja, MetodoPago metodo) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            BigDecimal total = em.createQuery(
                    "SELECT SUM(p.monto) FROM Pago p WHERE p.caja.idCaja = :idCaja AND p.metodo = :metodo", BigDecimal.class)
                    .setParameter("idCaja", idCaja)
                    .setParameter("metodo", metodo)
                    .getSingleResult();
            // SUM regresa null si no hay pagos; en ese caso son cero pesos
            return total == null ? new BigDecimal("0.00") : total;
        } finally {
            em.close();
        }
    }

    // Cuantos cobros se registraron en una caja con un metodo (efectivo, tarjeta o transferencia)
    @Override
    public int contarPorMetodo(int idCaja, MetodoPago metodo) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            Long total = em.createQuery(
                    "SELECT COUNT(p) FROM Pago p WHERE p.caja.idCaja = :idCaja AND p.metodo = :metodo", Long.class)
                    .setParameter("idCaja", idCaja)
                    .setParameter("metodo", metodo)
                    .getSingleResult();
            return total == null ? 0 : total.intValue();
        } finally {
            em.close();
        }
    }

    // Todos los pagos correspondientes a los pedidos indicados
    @Override
    public List<Pago> listarPorPedidos(List<Integer> idsPedidos) {
        if (idsPedidos == null || idsPedidos.isEmpty()) {
            return new ArrayList<>();
        }
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return em.createQuery(
                    "SELECT p FROM Pago p WHERE p.pedido.idPedido IN :ids ORDER BY p.fecha", Pago.class)
                    .setParameter("ids", idsPedidos)
                    .getResultList();
        } finally {
            em.close();
        }
    }
}
