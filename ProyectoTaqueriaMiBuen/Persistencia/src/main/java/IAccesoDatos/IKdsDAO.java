package IAccesoDatos;

import Entidades.DetallePedido;
import Enums.EstadoPreparacion;
import java.util.List;

/**
 * Operaciones de base de datos del monitor de cocina. 
 * La implementa KdsDAO. 
 * Las demas capas usan esta interfaz y no la clase directamente.
 *
 * @author Equipo 2
 */
public interface IKdsDAO {

    // Detalles que faltan por preparar en orden de turno.
    public List<DetallePedido> consultarPendientes();

    // Marca un detalle como listo.
    public void marcarListo(int idDetalle);

    // Pasa un detalle a EN_PREPARACION o LISTO.
    public void cambiarEstado(int idDetalle, EstadoPreparacion nuevo);

    // Guarda la hora del ultimo aviso de la terminal.
    public void registrarLatido(int idTerminal);

    // Segundos desde el ultimo latido, -1 si nunca hubo.
    public int segundosDesdeUltimoLatido();

    // Avanza todos los productos de una comanda (pedido + ronda) de un solo toque
    public int cambiarEstadoComanda(int idPedido, int ronda, EstadoPreparacion nuevo);

    // Regresa un detalle LISTO de parrilla a EN_PREPARACION (deshacer toque accidental)
    public void deshacerDetalle(int idDetalle);

    // Regresa a EN_PREPARACION todos los detalles LISTO de parrilla de una comanda
    public int deshacerComanda(int idPedido, int ronda);
}
