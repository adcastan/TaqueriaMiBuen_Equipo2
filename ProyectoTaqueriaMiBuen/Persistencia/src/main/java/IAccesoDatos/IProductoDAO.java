package IAccesoDatos;

import Entidades.Producto;
import java.util.List;
import java.util.Map;

/**
 * Operaciones de base de datos de los productos del menu. 
 * La implementa ProductoDAO. 
 * Las demas capas usan esta interfaz y no la clase directamente.
 * @author Equipo 2
 */
public interface IProductoDAO {

    // Guarda un producto nuevo.
    void registrar(Producto producto);

    // Producto por nombre o null.
    Producto buscarPorNombre(String nombre);

    // Producto por nombre con sus extras cargados.
    Producto buscarConExtras(String nombre);

    // Productos que se pueden vender.
    List<Producto> listarDisponibles();

    // De la lista de ids, los que estan agotados.
    List<Integer> buscarNoDisponibles(List<Integer> ids);

    // Producto por id con sus extras cargados.
    Producto buscarPorId(int idProducto);

    // Todo el menu con sus extras.
    List<Producto> listarConExtras();
    
    // Guarda los cambios de un producto (nombre, precio, categoria y extras).
    public void actualizar(Producto producto);

    // Marca el producto como disponible o agotado.
    public void cambiarDisponible(int idProducto, boolean disponible);

    // Da de baja logica un producto del menu (activo = false, sin borrar historial).
    public void darDeBaja(int idProducto);

    // Reemplaza las piezas (componentes) de un paquete.
    public void guardarComponentes(int idPaquete, Map<Integer, Integer> componentesPorId);

    // Paquetes activos que incluyen al producto indicado como componente.
    public List<Producto> buscarPaquetesActivosConComponente(int idComponente);
}
