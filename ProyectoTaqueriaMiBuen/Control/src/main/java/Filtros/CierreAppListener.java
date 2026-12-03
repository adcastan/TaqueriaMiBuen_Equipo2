package Filtros;

import Conexion.JPAUtil;
import jakarta.servlet.ServletContextEvent;
import jakarta.servlet.ServletContextListener;
import jakarta.servlet.annotation.WebListener;

/**
 * Cierra la fabrica de JPA cuando Tomcat detiene la aplicacion,
 * evitando conexiones colgadas hacia MySQL.
 *
 * @author Equipo 2
 */
@WebListener
public class CierreAppListener implements ServletContextListener {

    @Override
    public void contextDestroyed(ServletContextEvent sce) {
        JPAUtil.cerrar();
    }
}
