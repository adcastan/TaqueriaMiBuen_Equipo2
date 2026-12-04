/*
 * Click nbfs://nbhost/SystemFileSystem/Templates/Licenses/license-default.txt to change this license
 * Click nbfs://nbhost/SystemFileSystem/Templates/Classes/Class.java to edit this template
 */
package DTO;

import Entidades.Cancelacion;
import Entidades.DetalleExtra;
import Entidades.DetallePedido;
import Entidades.Pedido;
import Entidades.PedidoDomicilio;
import Entidades.PedidoLocal;
import Entidades.PedidoParaLlevar;
import Enums.EstadoPedido;
import Enums.EstadoPreparacion;
import Exceptions.NegocioException;
import Herramientas.Dinero;
import java.math.BigDecimal;
import java.time.DayOfWeek;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.TemporalAdjusters;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Reporte de ventas de un periodo.
 * Recibe los pedidos del periodo y en el constructor calcula el total vendido y
 * cuantos pedidos se cobraron.
 *
 * Las barras de la grafica y los productos mas vendidos se sacan con los
 * metodos de esta clase, usando lo que ya calcula las entidades
 * (Pedido.calcularTotal y DetallePedido.calcularImporte).
 *
 * Solo cuentan los pedidos PAGADO. Los ABIERTO o POR_COBRAR se cuentan aparte
 * para avisar que faltan por cobrar, y los CANCELADO no se toman en cuenta.
 *
 * @author Equipo 2
 */
public class ReporteVentas {

    private static final String[] DIAS = {"Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"};
    private static final String[] MESES = {"Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"};
    private static final DateTimeFormatter DIA_MES = DateTimeFormatter.ofPattern("dd/MM");
    private static final DateTimeFormatter FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");
    private static final int MAX_INCIDENCIAS_CANCELADAS = 20;

    private LocalDate fechaInicio;
    private LocalDate fechaFin;
    private int pedidosCobrados;
    private BigDecimal totalVendido = new BigDecimal("0.00");
    // Pedidos del periodo que siguen abiertos o por cobrar (flujo 2.2.6); no entran al total
    private int pedidosSinCobrar;
    private BigDecimal totalSinCobrar = new BigDecimal("0.00");
    // Control del turno (antihormiga): cancelaciones, descuentos y cortesias del periodo
    private int pedidosCancelados;
    private BigDecimal montoPedidosCancelados = new BigDecimal("0.00");
    private List<Map<String, Object>> listaCancelados = new ArrayList<>();
    private int detallesCancelados;
    private BigDecimal montoDetallesCancelados = new BigDecimal("0.00");
    private int descuentosAplicados;
    private BigDecimal totalDescuentos = new BigDecimal("0.00");
    private int cortesiasAplicadas;
    private BigDecimal totalCortesias = new BigDecimal("0.00");
    // Solo los pedidos PAGADO del periodo
    private List<Pedido> pedidos = new ArrayList<>();

    public ReporteVentas(LocalDate fechaInicio, LocalDate fechaFin, List<Pedido> pedidosDelPeriodo) {
        this(fechaInicio, fechaFin, pedidosDelPeriodo, null);
    }

    /**
     * Construye el reporte filtrando opcionalmente por origen de la venta:
     * TODOS (o null), COMEDOR (en mesa), LLEVAR (mostrador/telefono/WhatsApp) o APPS (DiDi/Uber).
     */
    public ReporteVentas(LocalDate fechaInicio, LocalDate fechaFin, List<Pedido> pedidosDelPeriodo, String origen) {
        this.fechaInicio = fechaInicio;
        this.fechaFin = fechaFin;
        for (Pedido pedido : pedidosDelPeriodo) {
            if (!coincideOrigen(pedido, origen)) {
                continue;
            }
            if (pedido.getEstado() == EstadoPedido.PAGADO) {
                pedidos.add(pedido);
                totalVendido = totalVendido.add(pedido.calcularTotal());
                if (pedido.getDescuento() != null && pedido.getDescuento().signum() > 0) {
                    descuentosAplicados++;
                    totalDescuentos = totalDescuentos.add(pedido.getDescuento());
                }
                for (DetallePedido d : pedido.getDetalles()) {
                    if (d.getEstadoPreparacion() == EstadoPreparacion.CANCELADO) {
                        detallesCancelados++;
                        montoDetallesCancelados = montoDetallesCancelados.add(d.calcularImporte());
                    } else if (d.isCortesia()) {
                        cortesiasAplicadas++;
                        totalCortesias = totalCortesias.add(valorBrutoDetalle(d));
                    }
                }
            } else if (pedido.getEstado() == EstadoPedido.ABIERTO || pedido.getEstado() == EstadoPedido.POR_COBRAR) {
                pedidosSinCobrar++;
                totalSinCobrar = totalSinCobrar.add(pedido.calcularTotal());
                for (DetallePedido d : pedido.getDetalles()) {
                    if (d.getEstadoPreparacion() == EstadoPreparacion.CANCELADO) {
                        detallesCancelados++;
                        montoDetallesCancelados = montoDetallesCancelados.add(d.calcularImporte());
                    }
                }
            } else if (pedido.getEstado() == EstadoPedido.CANCELADO) {
                pedidosCancelados++;
                BigDecimal montoPedido = new BigDecimal("0.00");
                for (DetallePedido d : pedido.getDetalles()) {
                    montoPedido = montoPedido.add(d.calcularImporte());
                }
                montoPedidosCancelados = montoPedidosCancelados.add(montoPedido);
                Map<String, Object> inc = new LinkedHashMap<>();
                inc.put("folio", pedido.getFolio());
                inc.put("destino", destino(pedido));
                Cancelacion c = pedido.getCancelacion();
                LocalDateTime fechaCanc = (c != null && c.getFecha() != null)
                        ? c.getFecha() : pedido.getFechaApertura();
                inc.put("fecha", fechaCanc == null ? "" : fechaCanc.format(FECHA_HORA));
                inc.put("motivo", c != null && c.getMotivo() != null ? c.getMotivo() : "");
                inc.put("autorizadaPor", c != null && c.getAutorizadaPor() != null ? c.getAutorizadaPor() : "");
                inc.put("monto", montoPedido);
                listaCancelados.add(inc);
            }
        }
        pedidosCobrados = pedidos.size();
        Collections.reverse(listaCancelados);
        if (listaCancelados.size() > MAX_INCIDENCIAS_CANCELADAS) {
            listaCancelados = new ArrayList<>(listaCancelados.subList(0, MAX_INCIDENCIAS_CANCELADAS));
        }
    }

    private BigDecimal valorBrutoDetalle(DetallePedido d) {
        BigDecimal costoExtras = BigDecimal.ZERO;
        for (DetalleExtra e : d.getExtras()) {
            if (e.getCostoExtra() != null) {
                costoExtras = costoExtras.add(e.getCostoExtra());
            }
        }
        return Dinero.redondear(d.getPrecioUnitario().add(costoExtras).multiply(d.getCantidad()));
    }

    private String destino(Pedido pedido) {
        if (pedido instanceof PedidoLocal) {
            return "Mesa " + ((PedidoLocal) pedido).getMesa().getNumero();
        }
        if (pedido instanceof PedidoParaLlevar) {
            return "Para llevar: " + ((PedidoParaLlevar) pedido).getNombreCliente();
        }
        if (pedido instanceof PedidoDomicilio) {
            PedidoDomicilio dom = (PedidoDomicilio) pedido;
            String cliente = dom.getDatosEntrega() == null ? "" : dom.getDatosEntrega().getNombreCliente();
            return "A domicilio: " + cliente;
        }
        return "Pedido " + pedido.getFolio();
    }

    public static boolean coincideOrigen(Pedido pedido, String origen) {
        if (origen == null || origen.isBlank() || "TODOS".equalsIgnoreCase(origen)) {
            return true;
        }
        if ("COMEDOR".equalsIgnoreCase(origen)) {
            return pedido.getCanal() == Enums.CanalPedido.MESA;
        }
        if ("APPS".equalsIgnoreCase(origen)) {
            return pedido.getCanal() != null && pedido.getCanal().esDeApp();
        }
        if ("LLEVAR".equalsIgnoreCase(origen)) {
            return pedido.getCanal() != Enums.CanalPedido.MESA && (pedido.getCanal() == null || !pedido.getCanal().esDeApp());
        }
        return true;
    }

    /**
     * Desglose simple de cuanto vendio el negocio en comedor, para llevar/domicilio directo y apps.
     */
    public List<Map<String, Object>> ventasPorOrigen() {
        BigDecimal comedor = new BigDecimal("0.00");
        BigDecimal llevar = new BigDecimal("0.00");
        BigDecimal apps = new BigDecimal("0.00");
        int nComedor = 0, nLlevar = 0, nApps = 0;
        for (Pedido p : pedidos) {
            BigDecimal t = p.calcularTotal();
            if (p.getCanal() == Enums.CanalPedido.MESA) {
                comedor = comedor.add(t);
                nComedor++;
            } else if (p.getCanal() != null && p.getCanal().esDeApp()) {
                apps = apps.add(t);
                nApps++;
            } else {
                llevar = llevar.add(t);
                nLlevar++;
            }
        }
        List<Map<String, Object>> lista = new ArrayList<>();
        if (nComedor > 0) lista.add(filaOrigen("Comedor (mesas)", nComedor, comedor));
        if (nLlevar > 0) lista.add(filaOrigen("Para llevar / WhatsApp", nLlevar, llevar));
        if (nApps > 0) lista.add(filaOrigen("Apps (DiDi / Uber)", nApps, apps));
        lista.sort((a, b) -> ((BigDecimal) b.get("total")).compareTo((BigDecimal) a.get("total")));
        return lista;
    }

    private Map<String, Object> filaOrigen(String nombre, int cantidad, BigDecimal total) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("nombre", nombre);
        m.put("pedidos", cantidad);
        m.put("total", total);
        return m;
    }

    /**
     * Una barra por cada dia, semana o mes del periodo, aunque no se haya
     * vendido nada (esa sale en $0.00 para que la grafica no se salte dias).
     * Cada barra trae: etiqueta, inicio, fin, pedidos y total.
     *
     * @param agrupar DIA, SEMANA o MES
     * @return 
     */
    public List<Map<String, Object>> ventasPor(String agrupar) {
        if (agrupar == null || !List.of("DIA", "SEMANA", "MES").contains(agrupar)) {
            throw new NegocioException("Elige si las ventas se agrupan por dia, semana o mes");
        }
        List<Map<String, Object>> barras = new ArrayList<>();
        LocalDate inicioBarra = inicioDePeriodo(fechaInicio, agrupar);
        while (!inicioBarra.isAfter(fechaFin)) {
            LocalDate siguiente = siguientePeriodo(inicioBarra, agrupar);
            // La primera y la ultima barra se recortan al rango que se eligio
            LocalDate desde = inicioBarra.isBefore(fechaInicio) ? fechaInicio : inicioBarra;
            LocalDate hasta = siguiente.minusDays(1).isAfter(fechaFin) ? fechaFin : siguiente.minusDays(1);

            List<Pedido> pedidosBarra = pedidosEntre(desde, hasta);
            BigDecimal total = new BigDecimal("0.00");
            for (Pedido pedido : pedidosBarra) {
                total = total.add(pedido.calcularTotal());
            }
            Map<String, Object> barra = new LinkedHashMap<>();
            barra.put("etiqueta", etiqueta(desde, hasta, agrupar));
            barra.put("inicio", desde.toString());
            barra.put("fin", hasta.toString());
            barra.put("pedidos", pedidosBarra.size());
            barra.put("total", total);
            barras.add(barra);
            inicioBarra = siguiente;
        }
        return barras;
    }

    /**
     * Productos mas vendidos por importe. 
     * No cuenta los productos cancelados ni las cortesias. 
     * Cada renglon trae: nombre, unidad, cantidad e importe.
     * @param limite
     * @return 
     */
    public List<Map<String, Object>> productosMasVendidos(int limite) {
        // Se juntan por producto: el mismo producto en varios pedidos se suma
        Map<Integer, Map<String, Object>> porProducto = new LinkedHashMap<>();
        for (Pedido pedido : pedidos) {
            for (DetallePedido detalle : pedido.detallesActivos()) {
                if (detalle.isCortesia()) {
                    continue;
                }
                Map<String, Object> renglon = porProducto.get(detalle.getProducto().getIdProducto());
                if (renglon == null) {
                    renglon = new LinkedHashMap<>();
                    renglon.put("nombre", detalle.getProducto().getNombre());
                    renglon.put("unidad", detalle.getProducto().getUnidadVenta().name());
                    renglon.put("cantidad", BigDecimal.ZERO);
                    renglon.put("importe", BigDecimal.ZERO);
                    porProducto.put(detalle.getProducto().getIdProducto(), renglon);
                }
                renglon.put("cantidad", ((BigDecimal) renglon.get("cantidad")).add(detalle.getCantidad()));
                renglon.put("importe", ((BigDecimal) renglon.get("importe")).add(detalle.calcularImporte()));
            }
        }
        // De mayor a menor importe y solo los primeros
        List<Map<String, Object>> lista = new ArrayList<>(porProducto.values());
        lista.sort((a, b) -> ((BigDecimal) b.get("importe")).compareTo((BigDecimal) a.get("importe")));
        return lista.size() > limite ? lista.subList(0, limite) : lista;
    }

    // Pedidos cobrados que se abrieron entre dos dias (incluye los dos)
    public List<Pedido> pedidosEntre(LocalDate desde, LocalDate hasta) {
        List<Pedido> lista = new ArrayList<>();
        for (Pedido pedido : pedidos) {
            LocalDate dia = pedido.getFechaApertura().toLocalDate();
            if (!dia.isBefore(desde) && !dia.isAfter(hasta)) {
                lista.add(pedido);
            }
        }
        return lista;
    }

    // Lunes de la semana o dia 1 del mes; por dia es la misma fecha.
    private LocalDate inicioDePeriodo(LocalDate fecha, String agrupar) {
        switch (agrupar) {
            case "SEMANA":
                return fecha.with(TemporalAdjusters.previousOrSame(DayOfWeek.MONDAY));
            case "MES":
                return fecha.withDayOfMonth(1);
            default:
                return fecha;
        }
    }

    private LocalDate siguientePeriodo(LocalDate fecha, String agrupar) {
        switch (agrupar) {
            case "SEMANA":
                return fecha.plusWeeks(1);
            case "MES":
                return fecha.plusMonths(1);
            default:
                return fecha.plusDays(1);
        }
    }

    private String etiqueta(LocalDate desde, LocalDate hasta, String agrupar) {
        switch (agrupar) {
            case "SEMANA":
                return desde.format(DIA_MES) + " - " + hasta.format(DIA_MES);
            case "MES":
                return MESES[desde.getMonthValue() - 1] + " " + desde.getYear();
            default:
                return DIAS[desde.getDayOfWeek().getValue() - 1] + " " + desde.getDayOfMonth();
        }
    }

    public LocalDate getFechaInicio() {
        return fechaInicio;
    }

    public LocalDate getFechaFin() {
        return fechaFin;
    }

    public int getPedidosCobrados() {
        return pedidosCobrados;
    }

    public BigDecimal getTotalVendido() {
        return totalVendido;
    }

    public int getPedidosSinCobrar() {
        return pedidosSinCobrar;
    }

    public BigDecimal getTotalSinCobrar() {
        return totalSinCobrar;
    }

    public int getPedidosCancelados() {
        return pedidosCancelados;
    }

    public BigDecimal getMontoPedidosCancelados() {
        return montoPedidosCancelados;
    }

    public List<Map<String, Object>> getListaCancelados() {
        return listaCancelados;
    }

    public int getDetallesCancelados() {
        return detallesCancelados;
    }

    public BigDecimal getMontoDetallesCancelados() {
        return montoDetallesCancelados;
    }

    public int getDescuentosAplicados() {
        return descuentosAplicados;
    }

    public BigDecimal getTotalDescuentos() {
        return totalDescuentos;
    }

    public int getCortesiasAplicadas() {
        return cortesiasAplicadas;
    }

    public BigDecimal getTotalCortesias() {
        return totalCortesias;
    }

    public List<Pedido> getPedidos() {
        return pedidos;
    }
}
