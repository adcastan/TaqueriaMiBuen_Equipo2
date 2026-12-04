package DAO;

import Conexion.JPAUtil;
import Entidades.IngredienteExtra;
import IAccesoDatos.IIngredienteExtraDAO;
import jakarta.persistence.EntityManager;
import java.util.List;
import java.util.Locale;

/**
 * Acceso a datos de los ingredientes extra que se pueden agregar a un producto.
 *
 * @author Equipo 2
 */
public class IngredienteExtraDAO implements IIngredienteExtraDAO {

    // Guarda un ingrediente extra con su precio (queso extra, aguacate...)
    @Override
    public void registrar(IngredienteExtra extra) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            em.persist(extra);
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo registrar el extra: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Guarda los cambios de nombre o precio de un extra
    @Override
    public void actualizar(IngredienteExtra extra) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            em.merge(extra);
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo actualizar el extra: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Busca un extra por su id; null si no existe
    @Override
    public IngredienteExtra buscarPorId(int idExtra) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return em.find(IngredienteExtra.class, idExtra);
        } finally {
            em.close();
        }
    }

    // Busca un extra activo con el mismo nombre (ignorando mayusculas y espacios); null si no existe
    @Override
    public IngredienteExtra buscarActivoPorNombre(String nombre) {
        String objetivo = normalizarNombre(nombre);
        if (objetivo.isEmpty()) {
            return null;
        }
        for (IngredienteExtra extra : listar()) {
            if (normalizarNombre(extra.getNombre()).equals(objetivo)) {
                return extra;
            }
        }
        return null;
    }

    private String normalizarNombre(String texto) {
        if (texto == null) {
            return "";
        }
        return texto.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
    }

    // Todos los extras que se pueden ofrecer
    @Override
    public List<IngredienteExtra> listar() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return em.createQuery("SELECT e FROM IngredienteExtra e WHERE e.activo = true ORDER BY e.nombre", IngredienteExtra.class)
                    .getResultList();
        } finally {
            em.close();
        }
    }
}
