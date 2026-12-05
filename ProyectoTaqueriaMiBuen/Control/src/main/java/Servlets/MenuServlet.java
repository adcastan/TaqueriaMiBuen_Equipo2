package Servlets;

import DTO.ProductoDTO;
import Entidades.Categoria;
import Entidades.IngredienteExtra;
import Entidades.Producto;
import Exceptions.NegocioException;
import IServicios.IMenuService;
import Servicios.MenuService;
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
 * Rutas del menu (consulta en toma de pedidos y administracion CU-01):
 *   GET    /api/menu                           categorias con sus productos y extras
 *   GET    /api/menu/categorias                lista de categorias
 *   GET    /api/menu/extras                    lista de ingredientes extra
 *   POST   /api/menu/productos                 alta de producto (solo ADMINISTRADOR)
 *   PUT    /api/menu/productos/{id}            modificar producto (solo ADMINISTRADOR)
 *   DELETE /api/menu/productos/{id}            baja logica de producto (solo ADMINISTRADOR)
 *   POST   /api/menu/productos/{id}/disponible marcar disponible/agotado (solo ADMINISTRADOR)
 *   POST   /api/menu/categorias                alta de categoria (solo ADMINISTRADOR)
 *   POST   /api/menu/extras                    alta de extra (solo ADMINISTRADOR)
 *
 * @author Equipo 2
 */
@WebServlet(urlPatterns = {"/api/menu", "/api/menu/*"})
public class MenuServlet extends HttpServlet {

    private static final Logger LOG = Logger.getLogger(MenuServlet.class.getName());
    private final IMenuService menuService = new MenuService();

    private static class NuevaCategoria {
        String nombre;
        Integer orden;
    }

    private static class NuevoExtra {
        String nombre;
        BigDecimal precio;
    }

    private static class Disponible {
        Boolean disponible;
    }

    @Override
    protected void doGet(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String ruta = req.getPathInfo();
        try {
            if (ruta == null || "/".equals(ruta)) {
                List<Map<String, Object>> categorias = new ArrayList<>();
                for (Map.Entry<Categoria, List<Producto>> entrada : menuService.obtenerMenu().entrySet()) {
                    categorias.add(Convertidor.categoria(entrada.getKey(), entrada.getValue()));
                }
                Json.enviar(resp, 200, categorias);
                return;
            }
            if ("/categorias".equals(ruta)) {
                List<Map<String, Object>> categorias = new ArrayList<>();
                for (Categoria c : menuService.obtenerCategorias()) {
                    categorias.add(Convertidor.categoriaResumen(c));
                }
                Json.enviar(resp, 200, categorias);
                return;
            }
            if ("/extras".equals(ruta)) {
                List<Map<String, Object>> extras = new ArrayList<>();
                for (IngredienteExtra e : menuService.obtenerExtras()) {
                    extras.add(Convertidor.extra(e));
                }
                Json.enviar(resp, 200, extras);
                return;
            }
            Json.error(resp, 404, "Ruta no encontrada");
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Error inesperado al cargar el menu", e);
            Json.error(resp, 500, "No se pudo cargar el menu. Intenta de nuevo.");
        }
    }

    @Override
    protected void doPost(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String ruta = req.getPathInfo();
        String[] partes = ruta == null ? new String[0] : ruta.split("/");
        try {
            if ("/productos".equals(ruta)) {
                ProductoDTO dto = Json.leer(req, ProductoDTO.class);
                Producto creado = menuService.registrarProducto(dto);
                Json.enviar(resp, 201, Convertidor.producto(creado));
                return;
            }
            if (partes.length == 4 && "productos".equals(partes[1]) && "disponible".equals(partes[3])) {
                int idProducto = Integer.parseInt(partes[2]);
                Disponible datos = Json.leer(req, Disponible.class);
                if (datos == null || datos.disponible == null) {
                    throw new NegocioException("Indica si el producto esta disponible");
                }
                menuService.cambiarDisponibilidad(idProducto, datos.disponible);
                resp.setStatus(204);
                return;
            }
            if ("/categorias".equals(ruta)) {
                NuevaCategoria datos = Json.leer(req, NuevaCategoria.class);
                if (datos == null) {
                    throw new IllegalArgumentException("Faltan los datos de la categoria");
                }
                int orden = datos.orden == null ? menuService.obtenerCategorias().size() + 1 : datos.orden;
                Categoria creada = menuService.registrarCategoria(datos.nombre, orden);
                Json.enviar(resp, 201, Convertidor.categoriaResumen(creada));
                return;
            }
            if ("/extras".equals(ruta)) {
                NuevoExtra datos = Json.leer(req, NuevoExtra.class);
                if (datos == null) {
                    throw new IllegalArgumentException("Faltan los datos del extra");
                }
                IngredienteExtra creado = menuService.registrarExtra(datos.nombre, datos.precio);
                Json.enviar(resp, 201, Convertidor.extra(creado));
                return;
            }
            Json.error(resp, 404, "Ruta no encontrada");
        } catch (NumberFormatException e) {
            Json.error(resp, 400, "El identificador debe ser un numero");
        } catch (NegocioException | IllegalArgumentException e) {
            Json.error(resp, 400, e.getMessage());
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Error inesperado al guardar en el menu", e);
            Json.error(resp, 500, "No se pudo guardar en el menu. Intenta de nuevo.");
        }
    }

    @Override
    protected void doPut(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String ruta = req.getPathInfo();
        String[] partes = ruta == null ? new String[0] : ruta.split("/");
        if (partes.length != 3 || !"productos".equals(partes[1])) {
            Json.error(resp, 404, "Ruta no encontrada");
            return;
        }
        try {
            int idProducto = Integer.parseInt(partes[2]);
            ProductoDTO dto = Json.leer(req, ProductoDTO.class);
            Producto actualizado = menuService.actualizarProducto(idProducto, dto);
            Json.enviar(resp, 200, Convertidor.producto(actualizado));
        } catch (NumberFormatException e) {
            Json.error(resp, 400, "El id del producto no es un numero");
        } catch (NegocioException | IllegalArgumentException e) {
            Json.error(resp, 400, e.getMessage());
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Error inesperado al actualizar el producto", e);
            Json.error(resp, 500, "No se pudo actualizar el producto. Intenta de nuevo.");
        }
    }

    @Override
    protected void doDelete(HttpServletRequest req, HttpServletResponse resp) throws IOException {
        String ruta = req.getPathInfo();
        String[] partes = ruta == null ? new String[0] : ruta.split("/");
        if (partes.length != 3 || !"productos".equals(partes[1])) {
            Json.error(resp, 404, "Ruta no encontrada");
            return;
        }
        try {
            int idProducto = Integer.parseInt(partes[2]);
            menuService.eliminarProducto(idProducto);
            resp.setStatus(204);
        } catch (NumberFormatException e) {
            Json.error(resp, 400, "El id del producto no es un numero");
        } catch (NegocioException e) {
            Json.error(resp, 409, e.getMessage());
        } catch (RuntimeException e) {
            LOG.log(Level.SEVERE, "Error inesperado al eliminar el producto", e);
            Json.error(resp, 500, "No se pudo eliminar el producto. Intenta de nuevo.");
        }
    }
}
