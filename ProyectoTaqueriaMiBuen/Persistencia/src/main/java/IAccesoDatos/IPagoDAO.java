package IAccesoDatos;

import Entidades.Pago;
import Enums.MetodoPago;
import java.math.BigDecimal;
import java.util.List;

/**
 * Operaciones de base de datos de los pagos (cobro de pedidos).
 * La implementa PagoDAO.
 * Las demas capas usan esta interfaz y no la clase directamente.
 *
 * @author Equipo 2
 */
public interface IPagoDAO {

    // Guarda el pago, deja el pedido PAGADO y libera la mesa si ya no tiene pedidos activos.
    public Pago registrarPago(Pago pago);

    // Pago de un pedido o null.
    public Pago buscarPorPedido(int idPedido);

    // Pagos recibidos en una caja.
    public List<Pago> listarPorCaja(int idCaja);

    // Suma de los pagos de una caja con un metodo (EFECTIVO, TARJETA o TRANSFERENCIA).
    public BigDecimal totalPorMetodo(int idCaja, MetodoPago metodo);

    // Cantidad de pagos registrados en una caja con un metodo (EFECTIVO, TARJETA o TRANSFERENCIA).
    public int contarPorMetodo(int idCaja, MetodoPago metodo);

    // Pagos de una lista de pedidos (para desglose por metodo en reportes).
    public List<Pago> listarPorPedidos(List<Integer> idsPedidos);
}

