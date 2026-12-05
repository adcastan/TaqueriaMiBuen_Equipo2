package Servlets;

import DTO.DetalleDTO;
import DTO.PedidoDTO;
import DTO.ResultadoEnvio;
import Entidades.Pedido;
import Entidades.Usuario;
import Exceptions.MesaOcupadaException;
import Exceptions.NegocioException;
import Exceptions.ProductoNoDisponibleException;
import Servicios.AutenticacionService;
import Servicios.PedidoService;
import Utilerias.Convertidor;
import Utilerias.Json;
import jakarta.servlet.annotation.WebServlet;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Peticiones de pedidos que hace pedido.js:
 *   GET  /api/pedidos: pedidos activos (para llevar y domicilio en el mapa)
 *   GET  /api/pedidos?id={idPedido}: un pedido con sus detalles
 *   GET  /api/pedidos?idMesa={idMesa}: pedido activo de una mesa (null si esta libre)
 *   GET  /api/pedidos?cuentasMesa={idMesa}: todas las cuentas vivas de una mesa o grupo de mesas
 *   POST /api/pedidos: crea el pedido y lo manda a cocina (PedidoDTO)
 *   POST /api/pedidos/{idPedido}/detalles: agrega una ronda de productos
 *   POST /api/pedidos/{idPedido}/detalles/{idDetalle}/cantidad: cambia la cantidad (solo en cola)
 *   POST /api/pedidos/{idPedido}/detalles/{idDetalle}/quitar: quita un producto (solo en cola)
 *   POST /api/pedidos/{idPedido}/detalles/{idDetalle}/cancelar: cancela un producto ya en preparacion (PIN de cajero)
 *   POST /api/pedidos/{idPedido}/cerrar: el cliente pide la cuenta
 *   POST /api/pedidos/{idPedido}/reabrir: vuelve a abrir una cuenta por cobrar
 *   POST /api/pedidos/{idPedido}/entregar: marca como listos los productos pendientes en cocina
 *   POST /api/pedidos/{idPedido}/mesa {idMesa}: pasa la cuenta a otra mesa libre (RN-12)
 *   POST /api/pedidos/{idPedido}/cancelar: cancela con motivo (y PIN si es mesero)
 *
 * Codigos que contesta, para que la pantalla sepa que hacer:
 *   200/201 todo bien, 400 dato mal capturado, 404 no existe,
 *   409 choque con algo que paso al mismo tiempo (mesa ya ocupada o producto agotado),
 *   500 fallo del sistema.
 *
 * @author Equipo 2
 */
@WebServlet(urlPatterns = {"/api/pedidos", "/api/pedidos/*"})
public class PedidoServlet extends HttpServlet {

    private static final Logger LOG = Logger.getLogger(PedidoServlet.class.getName());
    private final PedidoService pedidoService = new PedidoService();
    private final AutenticacionService autenticacionService = new AutenticacionService();

    // Cuerpo de POST /api/pedidos/{id}/detalles
    private static class NuevosDetalles {
        List<DetalleDTO> detalles;
        String claveEnvio;
    }

    // Cuerpo de POST .../cancelar (pedido o producto)
    private static class DatosCancelacion {
        String motivo;
        String pin;
    }

    // Cuerpo de POST .../cantidad (BigDecimal porque lo de kilo trae decimales)
    private static class NuevaCantidad {
        BigDecimal cantidad;
    }

    // Cuerpo de POST /api/pedidos/{id}/mesa
    private static class NuevaMesa {
        Integer idMesa;
    }

    // Consultas de pedidos (ver las rutas GET de arriba)
    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        try {
            String id = req.getParameter("id");
            String idMesa = req.getParameter("idMesa");
            String cuentasMesa = req.getParameter("cuentasMesa");
            if (cuentasMesa != null) {
                // Para elegir a que cuenta agregar cuando hay cuentas separadas
                List<Map<String, Object>> cuentas = new ArrayList<>();
                for (Pedido pedido : pedidoService.obtenerCuentasDeMesa(Integer.parseInt(cuentasMesa))) {
                    cuentas.add(Convertidor.pedido(pedido));
                }
                Json.enviar(resp, 200, cuentas);
            } else if (id != null) {
                Json.enviar(resp, 200, Convertidor.pedido(pedidoService.obtenerPedido(Integer.parseInt(id))));
            } else if (idMesa != null) {
                // Si la mesa esta libre se regresa null (no es un error)
                Pedido activo = pedidoService.obtenerPedidoActivo(Integer.parseInt(idMesa));
                Json.enviar(resp, 200, activo == null ? null : Convertidor.pedido(activo));
            } else {
                List<Map<String, Object>> lista = new ArrayList<>();
                for (Pedido pedido : pedidoService.obtenerPedidosActivos()) {
                    lista.add(Convertidor.pedido(pedido));
                }
                Json.enviar(resp, 200, lista);
            }
        } catch (NumberFormatException e) {
            Json.error(resp, 400, "El id no es un numero");
        } catch (NegocioException e) {
            Json.error(resp, 404, e.getMessage());
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Error inesperado al consultar pedidos", e);
            Json.error(resp, 500, "No se pudo consultar el pedido. Intenta de nuevo.");
        }
    }

    // Todas las acciones que cambian algo (ver las rutas POST de arriba)
    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        Usuario usuario = (Usuario) req.getSession().getAttribute("usuario");
        String ruta = req.getPathInfo();
        try {
            if (ruta == null || ruta.equals("/")) {
                // Convierte el JSON a PedidoDTO y lo manda al servicio.
                PedidoDTO dto = Json.leer(req, PedidoDTO.class);
                ResultadoEnvio resultado = pedidoService.crearPedido(dto, usuario);
                // 201 = se creo algo nuevo; si era un reintento se contesta 200 con el mismo pedido
                Json.enviar(resp, resultado.isRepetido() ? 200 : 201, resultado);
                return;
            }
            // "/8/cerrar" se parte en ["", "8", "cerrar"]
            // "/8/detalles/15/quitar" se parte en ["", "8", "detalles", "15", "quitar"]
            String[] partes = ruta.split("/");
            int idPedido = Integer.parseInt(partes[1]);
            if (partes.length == 3) {
                accionDePedido(req, resp, usuario, idPedido, partes[2]);
            } else if (partes.length == 5 && partes[2].equals("detalles")) {
                accionDeProducto(req, resp, usuario, idPedido, Integer.parseInt(partes[3]), partes[4]);
            } else {
                Json.error(resp, 404, "Ruta no encontrada");
            }
        } catch (NumberFormatException | ArrayIndexOutOfBoundsException e) {
            Json.error(resp, 400, "La ruta trae un id que no es numero");
        } catch (MesaOcupadaException e) {
            Json.error(resp, 409, e.getMessage());
        } catch (ProductoNoDisponibleException e) {
            Json.error(resp, 409, e.getMessage(), "productosNoDisponibles", e.getIdsProductos());
        } catch (NegocioException | IllegalArgumentException e) {
            Json.error(resp, 400, e.getMessage());
        } catch (RuntimeException e) {
            // Si la base no alcanzo a atender este envio por otro que llego al mismo tiempo,
            // se le pide al mesero que vuelva a enviar en lugar de ensenarle el error de Hibernate.
            if (esErrorDeadlock(e)) {
                LOG.log(Level.WARNING, "Contencion temporal al enviar pedido a cocina", e);
                Json.error(resp, 503, "La cocina estaba recibiendo otro pedido. Toca «Enviar a cocina» otra vez.");
            } else {
                LOG.log(Level.SEVERE, "Error inesperado al procesar la operacion del pedido", e);
                Json.error(resp, 500, "No se pudo completar la operacion. Intenta de nuevo.");
            }
        }
    }
    // true si el error viene de un error deadlock de MySQL (deadlock o espera muy larga) (fix de ERR 1)
    private boolean esErrorDeadlock(Throwable e) {
        for (Throwable t = e; t != null; t = t.getCause()) {
            String mensaje = String.valueOf(t.getMessage());
            if (mensaje.contains("Deadlock") || mensaje.contains("Lock wait timeout")
                    || t.getClass().getSimpleName().contains("LockAcquisition")) {
                return true;
            }
        }
        return false;
    }

    // Acciones sobre el pedido completo: detalles (nueva ronda), cerrar o cancelar
    private void accionDePedido(HttpServletRequest req, HttpServletResponse resp, Usuario usuario,
            int idPedido, String accion) throws IOException {
        switch (accion) {
            case "detalles":
                NuevosDetalles nuevos = Json.leer(req, NuevosDetalles.class);
                Json.enviar(resp, 200, pedidoService.agregarDetalles(idPedido, nuevos.detalles, usuario, nuevos.claveEnvio));
                break;
            case "cerrar":
                Pedido cerrado = pedidoService.cerrarPedido(idPedido, usuario);
                Json.enviar(resp, 200, Convertidor.pedido(pedidoService.obtenerPedido(cerrado.getIdPedido())));
                break;
            case "reabrir":
                Pedido reabierto = pedidoService.reabrirPedido(idPedido, usuario);
                Json.enviar(resp, 200, Convertidor.pedido(pedidoService.obtenerPedido(reabierto.getIdPedido())));
                break;
            case "entregar":
                Pedido entregado = pedidoService.marcarEntregadoCocina(idPedido, usuario);
                Json.enviar(resp, 200, Convertidor.pedido(entregado));
                break;
            case "cancelar":
                DatosCancelacion datos = Json.leer(req, DatosCancelacion.class);
                Usuario autoriza = quienAutoriza(req, usuario, datos.pin);
                pedidoService.cancelarPedido(idPedido, datos.motivo, autoriza, usuario);
                Json.enviar(resp, 200, Map.of("ok", true));
                break;
            case "mesa":
                NuevaMesa nuevaMesa = Json.leer(req, NuevaMesa.class);
                if (nuevaMesa == null || nuevaMesa.idMesa == null) {
                    throw new NegocioException("Elige la mesa a donde se pasa la cuenta");
                }
                Pedido movido = pedidoService.cambiarMesa(idPedido, nuevaMesa.idMesa, usuario);
                Json.enviar(resp, 200, Convertidor.pedido(pedidoService.obtenerPedido(movido.getIdPedido())));
                break;
            default:
                Json.error(resp, 404, "Ruta no encontrada");
        }
    }

    // Acciones sobre un solo producto del pedido; todas regresan el pedido ya actualizado
    private void accionDeProducto(HttpServletRequest req, HttpServletResponse resp, Usuario usuario,
            int idPedido, int idDetalle, String accion) throws IOException {
        Pedido pedido;
        switch (accion) {
            case "cantidad":
                NuevaCantidad nueva = Json.leer(req, NuevaCantidad.class);
                if (nueva.cantidad == null) {
                    throw new NegocioException("Falta la cantidad");
                }
                pedido = pedidoService.cambiarCantidad(idPedido, idDetalle, nueva.cantidad, usuario);
                break;
            case "quitar":
                pedido = pedidoService.quitarDetalle(idPedido, idDetalle, usuario);
                break;
            case "cancelar":
                DatosCancelacion datos = Json.leer(req, DatosCancelacion.class);
                Usuario autoriza = quienAutoriza(req, usuario, datos.pin);
                pedido = pedidoService.cancelarDetalle(idPedido, idDetalle, datos.motivo, autoriza, usuario);
                break;
            default:
                Json.error(resp, 404, "Ruta no encontrada");
                return;
        }
        Json.enviar(resp, 200, Convertidor.pedido(pedidoService.obtenerPedido(pedido.getIdPedido())));
    }

    // Si quien cancela es cajero o administrador se autoriza solo, si es mesero se pide PIN.
    private Usuario quienAutoriza(HttpServletRequest req, Usuario usuario, String pin) {
        // Si entre sus roles tiene cajero o administrador, el mismo autoriza
        String roles = "," + req.getSession().getAttribute("roles") + ",";
        if (roles.contains(",CAJERO,") || roles.contains(",ADMINISTRADOR,")) {
            return usuario;
        }
        try {
            return autenticacionService.validarAutorizacion(pin);
        } catch (NegocioException e) {
            // Mismo mensaje que pide el caso de uso (flujo 2.2.6)
            throw new NegocioException("Autorizacion no valida");
        }
    }
}
