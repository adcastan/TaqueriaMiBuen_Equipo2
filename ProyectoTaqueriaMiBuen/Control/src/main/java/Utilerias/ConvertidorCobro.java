package Utilerias;

import Entidades.Caja;
import Entidades.Corte;
import Entidades.DetalleExtra;
import Entidades.DetallePedido;
import Entidades.Pedido;
import Entidades.PedidoDomicilio;
import Entidades.PedidoLocal;
import Entidades.PedidoParaLlevar;
import Enums.EstadoPreparacion;
import java.math.BigDecimal;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Convierte a mapas (que luego Gson pasa a JSON) lo que necesita la pantalla
 * de cobro. Se hizo aparte de Convertidor para que la parte de cobro y la de
 * pedidos no se estorben cuando cada una cambia.
 *
 * @author Equipo 2
 */
public class ConvertidorCobro {

    private static final DateTimeFormatter HORA = DateTimeFormatter.ofPattern("HH:mm");
    private static final DateTimeFormatter FECHA_HORA = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm");

    private ConvertidorCobro() {
        // Solo tiene metodos estaticos
    }

    /**
     * Caja abierta para la pantalla de cobro, con lo cobrado por cada metodo.
     */
    public static Map<String, Object> caja(Caja caja, BigDecimal cobradoEfectivo, BigDecimal cobradoTarjeta,
            BigDecimal cobradoTransferencia) {
        return caja(caja, cobradoEfectivo, cobradoTarjeta, cobradoTransferencia, 0, 0, 0);
    }

    /**
     * Caja abierta con montos, conteos reales por metodo, efectivo esperado y ventas del turno.
     */
    public static Map<String, Object> caja(Caja caja, BigDecimal cobradoEfectivo, BigDecimal cobradoTarjeta,
            BigDecimal cobradoTransferencia, int conteoEfectivo, int conteoTarjeta, int conteoTransferencia) {
        BigDecimal montoInicial = caja.getMontoInicial() == null ? BigDecimal.ZERO : caja.getMontoInicial();
        BigDecimal efectivo = cobradoEfectivo == null ? BigDecimal.ZERO : cobradoEfectivo;
        BigDecimal tarjeta = cobradoTarjeta == null ? BigDecimal.ZERO : cobradoTarjeta;
        BigDecimal transferencia = cobradoTransferencia == null ? BigDecimal.ZERO : cobradoTransferencia;

        Map<String, Object> m = new LinkedHashMap<>();
        m.put("idCaja", caja.getIdCaja());
        m.put("abiertaPor", caja.getUsuario().getNombre());
        m.put("hora", caja.getFechaApertura() == null ? "" : caja.getFechaApertura().format(HORA));
        m.put("montoInicial", montoInicial);
        m.put("cobradoEfectivo", efectivo);
        m.put("cobradoTarjeta", tarjeta);
        m.put("cobradoTransferencia", transferencia);
        m.put("conteoEfectivo", conteoEfectivo);
        m.put("conteoTarjeta", conteoTarjeta);
        m.put("conteoTransferencia", conteoTransferencia);
        m.put("totalCobros", conteoEfectivo + conteoTarjeta + conteoTransferencia);
        m.put("efectivoEsperado", montoInicial.add(efectivo));
        m.put("ventasTurno", efectivo.add(tarjeta).add(transferencia));
        return m;
    }

    /**
     * Corte de turno generado al cerrar la caja, con el resumen de montos, arqueo y conteos.
     */
    public static Map<String, Object> corte(Corte corte, int conteoEfectivo, int conteoTarjeta,
            int conteoTransferencia) {
        Caja caja = corte.getCaja();
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("idCorte", corte.getIdCorte());
        m.put("idCaja", caja == null ? null : caja.getIdCaja());
        m.put("abiertaPor", caja == null || caja.getUsuario() == null ? "" : caja.getUsuario().getNombre());
        m.put("cerradaPor", corte.getUsuario() == null ? "" : corte.getUsuario().getNombre());
        m.put("fechaApertura", caja == null || caja.getFechaApertura() == null ? "" : caja.getFechaApertura().format(FECHA_HORA));
        String fechaCierre = "";
        if (caja != null && caja.getFechaCierre() != null) {
            fechaCierre = caja.getFechaCierre().format(FECHA_HORA);
        } else if (corte.getFecha() != null) {
            fechaCierre = corte.getFecha().format(FECHA_HORA);
        }
        m.put("fechaCierre", fechaCierre);
        m.put("montoInicial", caja == null || caja.getMontoInicial() == null ? BigDecimal.ZERO : caja.getMontoInicial());
        m.put("totalEfectivo", corte.getTotalEfectivo());
        m.put("totalTarjeta", corte.getTotalTarjeta());
        m.put("totalTransferencia", corte.getTotalTransferencia());
        m.put("totalVentas", corte.getTotalVentas());
        m.put("efectivoEsperado", corte.getEfectivoEsperado());
        m.put("efectivoContado", corte.getEfectivoContado());
        m.put("diferencia", corte.getDiferencia());
        m.put("conteoEfectivo", conteoEfectivo);
        m.put("conteoTarjeta", conteoTarjeta);
        m.put("conteoTransferencia", conteoTransferencia);
        m.put("totalCobros", conteoEfectivo + conteoTarjeta + conteoTransferencia);
        return m;
    }

    /**
     * Pedido por cobrar: a quien es (mesa o cliente), su total y sus renglones.
     * Lo cancelado no se manda porque no se cobra ni sale en el ticket.
     */
    public static Map<String, Object> pedido(Pedido pedido) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("idPedido", pedido.getIdPedido());
        m.put("folio", pedido.getFolio());
        m.put("estado", pedido.getEstado().name());
        m.put("destino", destino(pedido));
        m.put("canal", pedido.getCanal() == null ? null : pedido.getCanal().name());
        // Si es de app la pantalla no pide metodo: se registra como PLATAFORMA
        m.put("esDeApp", pedido.getCanal() != null && pedido.getCanal().esDeApp());
        m.put("hora", pedido.getFechaApertura() == null ? "" : pedido.getFechaApertura().format(HORA));
        m.put("total", pedido.getTotal() != null ? pedido.getTotal() : pedido.calcularTotal());
        m.put("descuento", pedido.getDescuento());
        m.put("pendientesCocina", pedido.productosPendientesEnCocina());
        if (pedido instanceof PedidoDomicilio) {
            m.put("costoEnvio", ((PedidoDomicilio) pedido).getCostoEnvio());
        }
        List<Map<String, Object>> renglones = new ArrayList<>();
        for (DetallePedido d : pedido.getDetalles()) {
            if (d.getEstadoPreparacion() == EstadoPreparacion.CANCELADO) {
                continue;
            }
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("idDetalle", d.getIdDetalle());
            // stripTrailingZeros para que salga "2" y no "2.000" en piezas
            r.put("cantidad", d.getCantidad().stripTrailingZeros().toPlainString());
            r.put("unidadVenta", d.getProducto().getUnidadVenta().name());
            r.put("producto", d.getProducto().getNombre());
            List<Map<String, Object>> extras = new ArrayList<>();
            for (DetalleExtra extra : d.getExtras()) {
                Map<String, Object> ex = new LinkedHashMap<>();
                ex.put("nombre", extra.getExtra().getNombre());
                ex.put("precio", extra.getCostoExtra() != null ? extra.getCostoExtra() : extra.getExtra().getPrecio());
                extras.add(ex);
            }
            r.put("extras", extras);
            r.put("importe", d.calcularImporte());
            r.put("cortesia", d.isCortesia());
            renglones.add(r);
        }
        m.put("detalles", renglones);
        return m;
    }

    // Texto corto para saber de quien es la cuenta: "Mesa 3", "Para llevar - Ana"...
    private static String destino(Pedido pedido) {
        if (pedido instanceof PedidoLocal) {
            return "Mesa " + ((PedidoLocal) pedido).getMesa().getNumero();
        }
        if (pedido instanceof PedidoParaLlevar) {
            return "Para llevar - " + ((PedidoParaLlevar) pedido).getNombreCliente();
        }
        if (pedido instanceof PedidoDomicilio) {
            PedidoDomicilio domicilio = (PedidoDomicilio) pedido;
            String cliente = domicilio.getDatosEntrega() == null ? "" : domicilio.getDatosEntrega().getNombreCliente();
            return "Domicilio - " + cliente;
        }
        return "Pedido " + pedido.getFolio();
    }
}
