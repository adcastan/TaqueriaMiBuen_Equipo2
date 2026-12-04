package IAccesoDatos;

import Entidades.IngredienteExtra;
import java.util.List;

/**
 * Operaciones de base de datos de los ingredientes extra del menu.
 * La implementa IngredienteExtraDAO.
 * Las demas capas usan esta interfaz y no la clase directamente.
 *
 * @author Equipo 2
 */
public interface IIngredienteExtraDAO {

    // Guarda un extra nuevo.
    public void registrar(IngredienteExtra extra);

    // Guarda los cambios de un extra.
    public void actualizar(IngredienteExtra extra);

    // Extra por su id o null.
    public IngredienteExtra buscarPorId(int idExtra);

    // Extra activo con el mismo nombre (ignorando mayusculas y espacios), o null.
    public IngredienteExtra buscarActivoPorNombre(String nombre);

    // Todos los extras en orden alfabetico.
    public List<IngredienteExtra> listar();
}

