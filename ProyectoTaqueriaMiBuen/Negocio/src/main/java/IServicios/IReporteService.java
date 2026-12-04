package IServicios;

import DTO.ReporteCompras;
import DTO.ReporteVentas;
import Entidades.Pago;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;

/**
 * Servicio de reportes.
 * La implementa ReporteService.
 * Las demas capas usan esta interfaz y no la clase directamente.
 *
 * @author Equipo 2
 */
public interface IReporteService {

    // Genera el reporte de compras de insumos de un periodo con su total.
    public ReporteCompras generarReporteCompras(LocalDateTime inicio, LocalDateTime fin);

    // Genera el reporte de ventas (CU-09) con los pedidos de un periodo.
    public ReporteVentas generarReporteVentas(LocalDate inicio, LocalDate fin);

    // Genera el reporte de ventas filtrado por origen (TODOS, COMEDOR, LLEVAR, APPS).
    public ReporteVentas generarReporteVentas(LocalDate inicio, LocalDate fin, String origen);

    // Reporte de ventas del periodo anterior de la misma duracion, para comparar.
    public ReporteVentas generarReporteAnterior(LocalDate inicio, LocalDate fin);

    // Reporte de ventas del periodo anterior filtrado por origen.
    public ReporteVentas generarReporteAnterior(LocalDate inicio, LocalDate fin, String origen);

    // Pagos registrados para una lista de pedidos (desglose por metodo en reportes).
    public List<Pago> obtenerPagosDePedidos(List<Integer> idsPedidos);
}