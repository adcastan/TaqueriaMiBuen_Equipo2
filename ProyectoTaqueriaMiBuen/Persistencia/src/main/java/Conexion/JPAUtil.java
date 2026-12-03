package Conexion;

import jakarta.persistence.EntityManager;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.Persistence;
import java.util.HashMap;
import java.util.Map;
import java.util.logging.Level;
import java.util.logging.Logger;

/**
 * Maneja la conexion con la base de datos por medio de JPA.
 * La fabrica se crea una sola vez y de ella se sacan los EntityManager.
 *
 * @author Equipo 2
 */
public class JPAUtil {

    // Debe coincidir con el nombre de la unidad en persistence.xml
    private static final String UNIDAD = "PersistenciaTaqueriaMiBuen";

    // Muestra errores importantes en consola.
    private static final Logger LOG_HIBERNATE = Logger.getLogger("org.hibernate");

    private static volatile EntityManagerFactory fabrica;

    // Cada operacion pide su propio EntityManager y lo cierra al terminar; es como pedir una charola, usarla y regresarla
    public static EntityManager obtenerEntityManager() {
        EntityManagerFactory actual = fabrica;
        if (actual == null || !actual.isOpen()) {
            synchronized (JPAUtil.class) {
                actual = fabrica;
                if (actual == null || !actual.isOpen()) {
                    LOG_HIBERNATE.setLevel(Level.SEVERE);
                    Map<String, String> props = construirPropiedades();
                    actual = props.isEmpty()
                            ? Persistence.createEntityManagerFactory(UNIDAD)
                            : Persistence.createEntityManagerFactory(UNIDAD, props);
                    fabrica = actual;
                }
            }
        }
        return actual.createEntityManager();
    }

    // Se llama al terminar el codigo para cerrar las conexiones
    public static void cerrar() {
        if (fabrica != null) {
            synchronized (JPAUtil.class) {
                if (fabrica != null) {
                    if (fabrica.isOpen()) {
                        fabrica.close();
                    }
                    fabrica = null;
                }
            }
        }
    }

    // Permite sobrescribir la conexion via -Dtaqueria.db.* o variables de entorno TAQUERIA_DB_*
    // sin modificar persistence.xml; si no estan definidas, se usan los valores de persistence.xml.
    private static Map<String, String> construirPropiedades() {
        Map<String, String> props = new HashMap<>();
        agregarOverride(props, "jakarta.persistence.jdbc.url", "taqueria.db.url", "TAQUERIA_DB_URL");
        agregarOverride(props, "jakarta.persistence.jdbc.user", "taqueria.db.user", "TAQUERIA_DB_USER");
        agregarOverride(props, "jakarta.persistence.jdbc.password", "taqueria.db.password", "TAQUERIA_DB_PASSWORD");
        return props;
    }

    private static void agregarOverride(Map<String, String> props, String claveJpa, String propJvm, String varEntorno) {
        String valor = System.getProperty(propJvm);
        if (valor == null || valor.isBlank()) {
            valor = System.getenv(varEntorno);
        }
        if (valor != null && !valor.isBlank()) {
            props.put(claveJpa, valor);
        }
    }
}
