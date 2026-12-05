/*
 * Click nbfs://nbhost/SystemFileSystem/Templates/Licenses/license-default.txt to change this license
 * Click nbfs://nbhost/SystemFileSystem/Templates/Classes/Class.java to edit this template
 */
package Servlets;

import DTO.ReporteVentas;
import Entidades.Pago;
import Entidades.Pedido;
import Entidades.PedidoDomicilio;
import Entidades.PedidoLocal;
import Enums.CanalPedido;
import Enums.MetodoPago;
import Exceptions.NegocioException;
import IServicios.IReporteService;
import Servicios.ReporteService;
import Utilerias.Json;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Atiende la pantalla del reporte de ventas. 
 * Solo entra el administrador (lo revisa FiltroSeguridad).
 * @author Equipo 2
 */
@WebServlet(urlPatterns = {"/api/reportes/ventas", "/api/reportes/ventas/*"})
public class ReporteServlet extends HttpServlet {

    private static final Logger LOG = Logger.getLogger(ReporteServlet.class.getName());
    // Cuantos productos se muestran en "Productos mas vendidos".
    private static final int PRODUCTOS_EN_REPORTE = 6;
    private static final DateTimeFormatter FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
    private static final List<String> ORIGENES_VALIDOS = List.of("TODOS", "COMEDOR", "LLEVAR", "APPS");

    private final IReporteService reporteService = new ReporteService();

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String ruta = req.getPathInfo();
        try {
            LocalDate inicio = fecha(req.getParameter("inicio"));
            LocalDate fin = fecha(req.getParameter("fin"));
            String origen = normalizarOrigen(req.getParameter("origen"));
            if (ruta == null || "/".equals(ruta)) {
                String agrupar = req.getParameter("agrupar");
                boolean comparar = "true".equals(req.getParameter("comparar"));
                Json.enviar(resp, 200, armarReporte(inicio, fin, agrupar, comparar, origen));
            } else if ("/pedidos".equals(ruta)) {
                ReporteVentas reporte = reporteService.generarReporteVentas(inicio, fin, origen);
                Json.enviar(resp, 200, armarPedidos(reporte.getPedidos()));
            } else {
                Json.error(resp, 404, "Ruta no encontrada");
            }
        } catch (DateTimeParseException e) {
            Json.error(resp, 400, "El rango de fechas no es valido");
        } catch (NegocioException | IllegalArgumentException e) {
            Json.error(resp, 400, e.getMessage());
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Error inesperado al generar el reporte de ventas", e);
            //  La pantalla muestra el mensaje con el boton Reintentar.
            Json.error(resp, 500, "No se pudo generar el reporte. Intenta de nuevo.");
        }
    }

    // Lo que necesita la pantalla: resumen, barras, productos, ventas por origen y comparativa opcional.
    private Map<String, Object> armarReporte(LocalDate inicio, LocalDate fin, String agrupar, boolean comparar, String origen) {
        ReporteVentas reporte = reporteService.generarReporteVentas(inicio, fin, origen);
        List<Map<String, Object>> barras = reporte.ventasPor(agrupar);

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("fechaInicio", reporte.getFechaInicio().toString());
        m.put("fechaFin", reporte.getFechaFin().toString());
        m.put("agrupar", agrupar);
        m.put("origen", origen);
        m.put("totalVendido", reporte.getTotalVendido());
        m.put("pedidosCobrados", reporte.getPedidosCobrados());
        m.put("pedidosSinCobrar", reporte.getPedidosSinCobrar());
        m.put("totalSinCobrar", reporte.getTotalSinCobrar());
        m.put("productos", reporte.productosMasVendidos(PRODUCTOS_EN_REPORTE));
        m.put("porOrigen", reporte.ventasPorOrigen());

        List<Integer> idsPagados = new ArrayList<>();
        for (Pedido p : reporte.getPedidos()) {
            idsPagados.add(p.getIdPedido());
        }
        m.put("porMetodoPago", armarPorMetodoPago(reporteService.obtenerPagosDePedidos(idsPagados)));
        m.put("controlTurno", armarControlTurno(reporte));

        if (comparar) {
            ReporteVentas anterior = reporteService.generarReporteAnterior(inicio, fin, origen);
            List<Map<String, Object>> barrasAnteriores = anterior.ventasPor(agrupar);
            // Cada barra se compara con la que ocupa el mismo lugar en el periodo anterior.
            // Si el periodo anterior tiene mas cubetas por cortes de calendario (semana/mes),
            // se acumula el excedente en la ultima barra para mantener coherencia con el total del pie.
            for (int i = 0; i < barras.size(); i++) {
                BigDecimal totalAnterior = i < barrasAnteriores.size()
                        ? (BigDecimal) barrasAnteriores.get(i).get("total")
                        : new BigDecimal("0.00");
                if (i == barras.size() - 1 && barrasAnteriores.size() > barras.size()) {
                    for (int j = barras.size(); j < barrasAnteriores.size(); j++) {
                        totalAnterior = totalAnterior.add((BigDecimal) barrasAnteriores.get(j).get("total"));
                    }
                }
                barras.get(i).put("totalAnterior", totalAnterior);
            }
            m.put("inicioAnterior", anterior.getFechaInicio().toString());
            m.put("finAnterior", anterior.getFechaFin().toString());
            m.put("totalAnterior", anterior.getTotalVendido());
            m.put("pedidosAnterior", anterior.getPedidosCobrados());
        }
        m.put("periodos", barras);
        return m;
    }

    private String normalizarOrigen(String origen) {
        if (origen == null || origen.isBlank()) {
            return "TODOS";
        }
        String limpio = origen.trim().toUpperCase();
        if (!ORIGENES_VALIDOS.contains(limpio)) {
            throw new IllegalArgumentException("El origen no es valido; usa TODOS, COMEDOR, LLEVAR o APPS");
        }
        return limpio;
    }

    // Desglose ordenado de lo cobrado por metodo de pago (efectivo, tarjeta, transferencia, apps).
    private List<Map<String, Object>> armarPorMetodoPago(List<Pago> pagos) {
        Map<MetodoPago, BigDecimal> totales = new EnumMap<>(MetodoPago.class);
        Map<MetodoPago, Integer> conteos = new EnumMap<>(MetodoPago.class);
        for (MetodoPago metodo : MetodoPago.values()) {
            totales.put(metodo, new BigDecimal("0.00"));
            conteos.put(metodo, 0);
        }
        BigDecimal sumaTotal = new BigDecimal("0.00");
        for (Pago pago : pagos) {
            if (pago.getMetodo() == null || pago.getMonto() == null) {
                continue;
            }
            totales.put(pago.getMetodo(), totales.get(pago.getMetodo()).add(pago.getMonto()));
            conteos.put(pago.getMetodo(), conteos.get(pago.getMetodo()) + 1);
            sumaTotal = sumaTotal.add(pago.getMonto());
        }
        MetodoPago[] orden = {
            MetodoPago.EFECTIVO, MetodoPago.TARJETA, MetodoPago.TRANSFERENCIA, MetodoPago.PLATAFORMA
        };
        List<Map<String, Object>> lista = new ArrayList<>();
        for (MetodoPago metodo : orden) {
            BigDecimal total = totales.get(metodo);
            BigDecimal porcentaje = sumaTotal.signum() == 0
                    ? new BigDecimal("0.0")
                    : total.multiply(BigDecimal.valueOf(100)).divide(sumaTotal, 1, RoundingMode.HALF_UP);
            Map<String, Object> fila = new LinkedHashMap<>();
            fila.put("clave", metodo.name());
            fila.put("etiqueta", etiquetaMetodo(metodo));
            fila.put("total", total);
            fila.put("pagos", conteos.get(metodo));
            fila.put("porcentaje", porcentaje);
            lista.add(fila);
        }
        return lista;
    }

    // Metricas de control del turno (antihormiga): cancelaciones, descuentos y cortesias.
    private Map<String, Object> armarControlTurno(ReporteVentas reporte) {
        Map<String, Object> control = new LinkedHashMap<>();
        control.put("pedidosCancelados", reporte.getPedidosCancelados());
        control.put("montoPedidosCancelados", reporte.getMontoPedidosCancelados());
        control.put("detallesCancelados", reporte.getDetallesCancelados());
        control.put("montoDetallesCancelados", reporte.getMontoDetallesCancelados());
        control.put("descuentosAplicados", reporte.getDescuentosAplicados());
        control.put("totalDescuentos", reporte.getTotalDescuentos());
        control.put("cortesiasAplicadas", reporte.getCortesiasAplicadas());
        control.put("totalCortesias", reporte.getTotalCortesias());
        control.put("cancelados", reporte.getListaCancelados());
        return control;
    }

    private String etiquetaMetodo(MetodoPago metodo) {
        if (metodo == null) {
            return "";
        }
        switch (metodo) {
            case EFECTIVO:
                return "Efectivo";
            case TARJETA:
                return "Tarjeta";
            case TRANSFERENCIA:
                return "Transferencia";
            case PLATAFORMA:
                return "Apps (DiDi / Uber)";
            default:
                return metodo.name();
        }
    }

    // Lista de pedidos de una barra.
    private List<Map<String, Object>> armarPedidos(List<Pedido> pedidos) {
        List<Integer> ids = new ArrayList<>();
        for (Pedido pedido : pedidos) {
            ids.add(pedido.getIdPedido());
        }
        Map<Integer, List<Pago>> pagosPorPedido = new LinkedHashMap<>();
        for (Pago pago : reporteService.obtenerPagosDePedidos(ids)) {
            Integer idPed = pago.getPedido().getIdPedido();
            pagosPorPedido.computeIfAbsent(idPed, k -> new ArrayList<>()).add(pago);
        }

        List<Map<String, Object>> lista = new ArrayList<>();
        for (Pedido pedido : pedidos) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("idPedido", pedido.getIdPedido());
            m.put("folio", pedido.getFolio());
            m.put("fecha", pedido.getFechaApertura().format(FECHA_HORA));
            m.put("tipo", tipo(pedido));
            m.put("total", pedido.calcularTotal());
            List<Pago> pagosPedido = pagosPorPedido.get(pedido.getIdPedido());
            String metodoTexto;
            if (pagosPedido == null || pagosPedido.isEmpty()) {
                metodoTexto = "—";
            } else if (pagosPedido.size() > 1) {
                metodoTexto = "Varios";
            } else {
                metodoTexto = etiquetaMetodo(pagosPedido.get(0).getMetodo());
            }
            m.put("metodoPago", metodoTexto);
            lista.add(m);
        }
        return lista;
    }

    // "Mesa 4", "Para llevar" o "A domicilio", con la app si vino de DiDi o Uber.
    private String tipo(Pedido pedido) {
        String tipo;
        if (pedido instanceof PedidoLocal) {
            tipo = "Mesa " + ((PedidoLocal) pedido).getMesa().getNumero();
        } else if (pedido instanceof PedidoDomicilio) {
            tipo = "A domicilio";
        } else {
            tipo = "Para llevar";
        }
        if (pedido.getCanal() == CanalPedido.DIDI_FOOD) {
            tipo += " (DiDi Food)";
        } else if (pedido.getCanal() == CanalPedido.UBER_EATS) {
            tipo += " (Uber Eats)";
        }
        return tipo;
    }

    // fecha
    private LocalDate fecha(String texto) {
        return texto == null || texto.isBlank() ? null : LocalDate.parse(texto);
    }
}
