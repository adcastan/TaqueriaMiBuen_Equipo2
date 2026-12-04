package DAO;

import Conexion.JPAUtil;
import Entidades.PaqueteComponente;
import Entidades.Producto;
import IAccesoDatos.IProductoDAO;
import jakarta.persistence.EntityManager;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * Acceso a datos de los productos del menu.
 *
 * @author Equipo 2
 */
public class ProductoDAO implements IProductoDAO {

    // Guarda un producto nuevo del menu junto con sus extras
    @Override
    public void registrar(Producto producto) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            em.persist(producto);
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo registrar el producto: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Busca un producto por su nombre exacto; null si no existe
    @Override
    public Producto buscarPorNombre(String nombre) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Producto> lista = em.createQuery(
                    "SELECT p FROM Producto p WHERE p.nombre = :nombre AND p.activo = true", Producto.class)
                    .setParameter("nombre", nombre)
                    .getResultList();
            return lista.isEmpty() ? null : lista.get(0);
        } finally {
            em.close();
        }
    }

    /**
     * Busca el producto y carga tambien los extras que admite.
     */
    @Override
    public Producto buscarConExtras(String nombre) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Producto> lista = em.createQuery(
                    "SELECT p FROM Producto p WHERE p.nombre = :nombre AND p.activo = true", Producto.class)
                    .setParameter("nombre", nombre)
                    .getResultList();
            if (lista.isEmpty()) {
                return null;
            }
            Producto producto = lista.get(0);
            producto.getExtras().size(); // se leen antes de cerrar el EntityManager
            return producto;
        } finally {
            em.close();
        }
    }

    /**
     * Productos que se pueden vender, en el orden del menu.
     */
    @Override
    public List<Producto> listarDisponibles() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return em.createQuery(
                    "SELECT p FROM Producto p WHERE p.disponible = true AND p.activo = true ORDER BY p.categoria.orden, p.nombre",
                    Producto.class)
                    .getResultList();
        } finally {
            em.close();
        }
    }

    /**
     * De la lista de ids, regresa los productos que ya no estan disponibles.
     */
    @Override
    public List<Integer> buscarNoDisponibles(List<Integer> ids) {
        if (ids == null || ids.isEmpty()) {
            return new ArrayList<>();
        }
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return em.createQuery(
                    "SELECT p.idProducto FROM Producto p WHERE p.idProducto IN :ids AND (p.disponible = false OR p.activo = false)",
                    Integer.class)
                    .setParameter("ids", ids)
                    .getResultList();
        } finally {
            em.close();
        }
    }

    /**
     * Busca un producto por su id y carga sus extras. Lo usa el servicio de
     * pedidos para armar cada detalle.
     *
     * @param idProducto
     * @return
     */
    @Override
    public Producto buscarPorId(int idProducto) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            Producto producto = em.find(Producto.class, idProducto);
            if (producto != null) {
                producto.getExtras().size(); // Antes de cerrar el EntityManager, se leen.
            }
            return producto;
        } finally {
            em.close();
        }
    }

    /**
     * Todo el menu con sus extras, ordenado por categoria. 
     * Los agotados se muestran deshabilitados en la pantalla.
     * @return
     */
    @Override
    public List<Producto> listarConExtras() {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            List<Producto> productos = em.createQuery(
                    "SELECT p FROM Producto p WHERE p.activo = true ORDER BY p.categoria.orden, p.nombre", Producto.class)
                    .getResultList();
            for (Producto p : productos) {
                p.getExtras().size();
            }
            return productos;
        } finally {
            em.close();
        }
    }

    // Guarda los cambios de un producto (nombre, precio, categoria, extras)
    @Override
    public void actualizar(Producto producto) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            em.merge(producto);
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo actualizar el producto: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Da de baja o vuelve a dar de alta un producto en el menu sin borrarlo
    @Override
    public void cambiarDisponible(int idProducto, boolean disponible) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Producto producto = em.find(Producto.class, idProducto);
            producto.setDisponible(disponible);
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo cambiar la disponibilidad: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Baja logica: oculta el producto del menu sin borrarlo para cuidar pedidos viejos
    @Override
    public void darDeBaja(int idProducto) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            Producto producto = em.find(Producto.class, idProducto);
            if (producto != null) {
                producto.setActivo(false);
                producto.setDisponible(false);
            }
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudo dar de baja el producto: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Reemplaza las piezas de un paquete en paquete_componente
    @Override
    public void guardarComponentes(int idPaquete, Map<Integer, Integer> componentesPorId) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            em.getTransaction().begin();
            em.createQuery("DELETE FROM PaqueteComponente pc WHERE pc.paquete.idProducto = :id")
                    .setParameter("id", idPaquete)
                    .executeUpdate();
            if (componentesPorId != null && !componentesPorId.isEmpty()) {
                Producto paquete = em.find(Producto.class, idPaquete);
                for (Map.Entry<Integer, Integer> entrada : componentesPorId.entrySet()) {
                    Producto comp = em.find(Producto.class, entrada.getKey());
                    if (comp != null && entrada.getValue() != null && entrada.getValue() > 0) {
                        em.persist(new PaqueteComponente(paquete, comp, entrada.getValue()));
                    }
                }
            }
            em.getTransaction().commit();
        } catch (Exception e) {
            if (em.getTransaction().isActive()) {
                em.getTransaction().rollback();
            }
            throw new RuntimeException("No se pudieron guardar las piezas del paquete: " + e.getMessage(), e);
        } finally {
            em.close();
        }
    }

    // Paquetes activos que usan este producto como una de sus piezas
    @Override
    public List<Producto> buscarPaquetesActivosConComponente(int idComponente) {
        EntityManager em = JPAUtil.obtenerEntityManager();
        try {
            return em.createQuery(
                    "SELECT DISTINCT pc.paquete FROM PaqueteComponente pc "
                    + "WHERE pc.componente.idProducto = :id AND pc.paquete.activo = true",
                    Producto.class)
                    .setParameter("id", idComponente)
                    .getResultList();
        } finally {
            em.close();
        }
    }
}
