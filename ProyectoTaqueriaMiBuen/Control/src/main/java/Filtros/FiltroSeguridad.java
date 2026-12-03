package Filtros;

import Utilerias.Json;
import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.annotation.WebFilter;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import java.io.IOException;
import java.util.List;

/**
 * Revisa cada peticion antes de que llegue a un servlet o a una pagina.
 * 1. Sin sesion solo se puede ver el login, los estilos y las imagenes.
 * 2. El monitor de cocina es para COCINERO y ADMINISTRADOR.
 * 3. Mesas y pedidos son para MESERO, CAJERO y ADMINISTRADOR.
 * 4. El cobro y la caja son para CAJERO y ADMINISTRADOR.
 * @author Equipo 2
 */
@WebFilter("/*")
public class FiltroSeguridad implements Filter {

    // Rutas que se pueden abrir sin haber iniciado sesion
    private static final List<String> LIBRES = List.of("/login", "/login.jsp", "/estilos.css");
    private static final List<String> ROLES_COCINA = List.of("COCINERO", "ADMINISTRADOR");
    private static final List<String> ROLES_PEDIDOS = List.of("MESERO", "CAJERO", "ADMINISTRADOR");
    private static final List<String> ROLES_CAJA = List.of("CAJERO", "ADMINISTRADOR");
    private static final List<String> ROLES_REPORTES = List.of("ADMINISTRADOR");
    
    // Pasa por aqui TODA peticion: si no hay sesion o el rol no tiene permiso, no la deja seguir
    @Override
    public void doFilter(ServletRequest request, ServletResponse response, FilterChain chain)throws IOException, ServletException {
        HttpServletRequest req = (HttpServletRequest) request;
        HttpServletResponse resp = (HttpServletResponse) response;
        String ruta = obtenerRuta(req);

        if (ruta.isEmpty() || ruta.equals("/") || LIBRES.contains(ruta)
                || ruta.startsWith("/assets/") || ruta.startsWith("/js/")) {
            chain.doFilter(request, response);
            return;
        }

        HttpSession sesion = req.getSession(false);
        String roles = sesion == null ? null : (String) sesion.getAttribute("roles");
        if (roles == null) {
            negar(req, resp, 401, "Inicia sesion para continuar");
            return;
        }

        boolean esCocina = ruta.startsWith("/api/kds") || ruta.equals("/kds.jsp");
        boolean esCaja = ruta.startsWith("/api/cobros") || ruta.equals("/cobro.jsp");
        boolean esReporte = ruta.startsWith("/api/reportes") || ruta.equals("/reportes.jsp");
        // GET /api/menu y /api/menu/ lo usan los meseros al tomar pedidos; administrar el menu es solo ADMINISTRADOR
        boolean esConsultaMenu = "GET".equalsIgnoreCase(req.getMethod())
                && (ruta.equals("/api/menu") || ruta.equals("/api/menu/"));
        boolean esAdminMenu = ruta.equals("/menu.jsp")
                || (ruta.startsWith("/api/menu") && !esConsultaMenu);

        // Cada zona tiene sus roles: cocina, caja, administracion o pedidos. Antes la caja no se
        // revisaba y un mesero podia abrir la pantalla de cobro escribiendo la ruta
        List<String> permitidos = ROLES_PEDIDOS;
        if (esCocina) {
            permitidos = ROLES_COCINA;
        } else if (esCaja) {
            permitidos = ROLES_CAJA;
        } else if (esReporte || esAdminMenu) {
            permitidos = ROLES_REPORTES;
        }
        if (!ruta.equals("/logout") && !tieneAlguno(roles, permitidos)) {
            negar(req, resp, 403, "Tu rol no tiene permiso para esta pantalla");
            return;
        }
        chain.doFilter(request, response);
    }

    /**
     * true si alguno de los roles de la sesion esta en la lista de permitidos.
     * Los roles vienen como "CAJERO,MESERO" porque una cuenta puede tener varios.
     */
    private boolean tieneAlguno(String roles, List<String> permitidos) {
        for (String rol : roles.split(",")) {
            if (permitidos.contains(rol.trim())) {
                return true;
            }
        }
        return false;
    }

    // Quita el contextPath y parametros de ruta como ;jsessionid=... antes de validar permisos
    private String obtenerRuta(HttpServletRequest req) {
        String ruta = req.getRequestURI().substring(req.getContextPath().length());
        int puntoComa = ruta.indexOf(';');
        if (puntoComa >= 0) {
            ruta = ruta.substring(0, puntoComa);
        }
        return ruta;
    }

    // A la API se le contesta JSON. 
    // Si una pagina pide sesion se manda al login,
    // y si le falta permiso se muestra el error 403 de Tomcat.
    private void negar(HttpServletRequest req, HttpServletResponse resp, int estado, String mensaje)
            throws IOException {
        String ruta = obtenerRuta(req);
        if (ruta.startsWith("/api/")) {
            Json.error(resp, estado, mensaje);
        } else if (estado == 401) {
            resp.sendRedirect(req.getContextPath() + "/login.jsp");
        } else {
            resp.sendError(estado, mensaje);
        }
    }
}