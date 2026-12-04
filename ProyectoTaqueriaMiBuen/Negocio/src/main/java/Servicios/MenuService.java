package Servicios;

import DAO.CategoriaDAO;
import DAO.IngredienteExtraDAO;
import DAO.ProductoDAO;
import DTO.ProductoDTO;
import Entidades.Categoria;
import Entidades.IngredienteExtra;
import Entidades.Producto;
import Enums.UnidadVenta;
import Exceptions.NegocioException;
import Herramientas.Dinero;
import IAccesoDatos.ICategoriaDAO;
import IAccesoDatos.IIngredienteExtraDAO;
import IAccesoDatos.IProductoDAO;
import IServicios.IMenuService;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Consulta del menu para la toma de pedido (control Consultar Menu).
 *
 * @author Equipo 2
 */
public class MenuService implements IMenuService {

    private final ICategoriaDAO categoriaDAO = new CategoriaDAO();
    private final IProductoDAO productoDAO = new ProductoDAO();
    private final IIngredienteExtraDAO extraDAO = new IngredienteExtraDAO();

    /**
     * Regresa cada categoria con sus productos, en el orden del menu. Se
     * incluyen los agotados para que la pantalla los muestre deshabilitados.
     * @return 
     */
    @Override
    public Map<Categoria, List<Producto>> obtenerMenu() {
        Map<Categoria, List<Producto>> menu = new LinkedHashMap<>();
        List<Categoria> categorias = categoriaDAO.listar();
        for (Categoria categoria : categorias) {
            menu.put(categoria, new ArrayList<>());
        }
        //Se acomoda cada producto en la lista de su categoria
        for (Producto producto : productoDAO.listarConExtras()) {
            for (Categoria categoria : categorias) {
                if (categoria.getIdCategoria().equals(producto.getCategoria().getIdCategoria())) {
                    menu.get(categoria).add(producto);
                }
            }
        }
        return menu;
    }

    /**
     * Productos que prepara la parrilla, para que en el monitor se puedan
     * marcar como agotados con un toque (RN-05).
     */
    @Override
    public List<Producto> obtenerProductosDeParrilla() {
        List<Producto> deParrilla = new ArrayList<>();
        for (Producto producto : productoDAO.listarConExtras()) {
            // Los paquetes no se marcan: se agotan solos si se acaba una de sus piezas
            if (producto.isPasaPorParrilla() && !producto.esPaquete()) {
                deParrilla.add(producto);
            }
        }
        return deParrilla;
    }

    /**
     * Regresa true si todos los productos de la lista siguen disponibles.
     * @param idsProductos
     * @return 
     */
    @Override
    public boolean validarDisponibilidad(List<Integer> idsProductos) {
        return productoDAO.buscarNoDisponibles(idsProductos).isEmpty();
    }

    // Un producto con sus extras, o null si no existe
    @Override
    public Producto obtenerProducto(int idProducto) {
        return productoDAO.buscarPorId(idProducto);
    }

    // Las categorias del menu en su orden
    @Override
    public List<Categoria> obtenerCategorias() {
        return categoriaDAO.listar();
    }

    // Da de alta una categoria nueva sin repetir nombre
    @Override
    public Categoria registrarCategoria(String nombre, int orden) {
        if (nombre == null || nombre.isBlank()) {
            throw new NegocioException("Escribe el nombre de la categoria");
        }
        String nombreLimpio = nombre.trim();
        if (nombreLimpio.length() > 50) {
            throw new NegocioException("El nombre de la categoria no puede pasar de 50 letras");
        }
        if (categoriaDAO.buscarPorNombre(nombreLimpio) != null) {
            throw new NegocioException("Ya existe la categoria " + nombreLimpio);
        }
        Categoria categoria = new Categoria(nombreLimpio, orden);
        categoriaDAO.registrar(categoria);
        return categoria;
    }

    /**
     * Primero se guarda el producto y despues se le ponen los extras y las piezas
     * de paquete que ya existen, asi JPA no intenta registrar otra vez esas entidades.
     * @param dto
     * @return 
     */
    @Override
    public Producto registrarProducto(ProductoDTO dto) {
        validarProducto(dto, null);
        Categoria categoria = obtenerCategoria(dto.getIdCategoria());
        String nombreLimpio = dto.getNombre().trim();
        Producto existente = productoDAO.buscarPorNombre(nombreLimpio);
        if (existente != null && existente.isActivo()) {
            throw new NegocioException("Ya existe un producto llamado " + nombreLimpio);
        }
        Map<Integer, Integer> componentes = validarComponentes(dto.getComponentes(), null);
        List<IngredienteExtra> extras = buscarExtras(dto.getIdsExtras());

        Producto producto = new Producto(categoria, nombreLimpio, limpiarDescripcion(dto.getDescripcion()),
                Dinero.redondear(dto.getPrecio()));
        producto.setPrecioApps(dto.getPrecioApps() == null ? null : Dinero.redondear(dto.getPrecioApps()));
        producto.setUnidadVenta(leerUnidadVenta(dto.getUnidadVenta()));
        producto.setPasaPorParrilla(dto.isPasaPorParrilla());
        producto.setDisponible(dto.isDisponible());
        producto.setActivo(true);
        productoDAO.registrar(producto);
        if (!extras.isEmpty()) {
            producto.setExtras(extras);
            productoDAO.actualizar(producto);
        }
        if (!componentes.isEmpty()) {
            productoDAO.guardarComponentes(producto.getIdProducto(), componentes);
        }
        return productoDAO.buscarPorId(producto.getIdProducto());
    }

    // Cambia los datos de un producto revisando que vengan bien (CU-01)
    @Override
    public Producto actualizarProducto(int idProducto, ProductoDTO dto) {
        Producto producto = productoDAO.buscarPorId(idProducto);
        if (producto == null || !producto.isActivo()) {
            throw new NegocioException("No existe el producto " + idProducto);
        }
        validarProducto(dto, idProducto);
        String nombreLimpio = dto.getNombre().trim();
        Producto otro = productoDAO.buscarPorNombre(nombreLimpio);
        if (otro != null && otro.isActivo() && !otro.getIdProducto().equals(idProducto)) {
            throw new NegocioException("Ya existe otro producto llamado " + nombreLimpio);
        }
        Map<Integer, Integer> componentes = validarComponentes(dto.getComponentes(), idProducto);
        List<IngredienteExtra> extras = buscarExtras(dto.getIdsExtras());

        producto.setCategoria(obtenerCategoria(dto.getIdCategoria()));
        producto.setNombre(nombreLimpio);
        producto.setDescripcion(limpiarDescripcion(dto.getDescripcion()));
        producto.setPrecio(Dinero.redondear(dto.getPrecio()));
        producto.setPrecioApps(dto.getPrecioApps() == null ? null : Dinero.redondear(dto.getPrecioApps()));
        producto.setUnidadVenta(leerUnidadVenta(dto.getUnidadVenta()));
        producto.setPasaPorParrilla(dto.isPasaPorParrilla());
        producto.setDisponible(dto.isDisponible());
        producto.setExtras(extras);
        productoDAO.actualizar(producto);
        productoDAO.guardarComponentes(idProducto, componentes);
        return productoDAO.buscarPorId(idProducto);
    }

    // Da de baja o de alta un producto en el menu (por ejemplo, cuando se acaba)
    @Override
    public void cambiarDisponibilidad(int idProducto, boolean disponible) {
        Producto producto = productoDAO.buscarPorId(idProducto);
        if (producto == null || !producto.isActivo()) {
            throw new NegocioException("No existe el producto " + idProducto);
        }
        productoDAO.cambiarDisponible(idProducto, disponible);
    }

    // Baja logica de un producto del menu (no se borra de la BD para conservar pedidos historicos)
    @Override
    public void eliminarProducto(int idProducto) {
        Producto producto = productoDAO.buscarPorId(idProducto);
        if (producto == null || !producto.isActivo()) {
            throw new NegocioException("No existe el producto " + idProducto);
        }
        List<Producto> paquetes = productoDAO.buscarPaquetesActivosConComponente(idProducto);
        if (!paquetes.isEmpty()) {
            throw new NegocioException("No se puede eliminar porque forma parte del paquete "
                    + paquetes.get(0).getNombre());
        }
        productoDAO.darDeBaja(idProducto);
    }

    // Da de alta un ingrediente extra con su precio
    @Override
    public IngredienteExtra registrarExtra(String nombre, BigDecimal precio) {
        if (nombre == null || nombre.isBlank()) {
            throw new NegocioException("Escribe el nombre del extra");
        }
        String nombreLimpio = nombre.trim();
        if (nombreLimpio.length() > 60) {
            throw new NegocioException("El nombre del extra no puede pasar de 60 letras");
        }
        // Precio cero = opcion sin costo ("Sin cebolla"); nunca negativo
        if (precio == null || precio.signum() < 0) {
            throw new NegocioException("El precio del extra no puede ser negativo");
        }
        if (extraDAO.buscarActivoPorNombre(nombreLimpio) != null) {
            throw new NegocioException("Ya existe un extra con ese nombre");
        }
        IngredienteExtra extra = new IngredienteExtra(nombreLimpio, Dinero.redondear(precio));
        extraDAO.registrar(extra);
        return extra;
    }

    // Todos los ingredientes extra
    @Override
    public List<IngredienteExtra> obtenerExtras() {
        return extraDAO.listar();
    }

    // El producto necesita nombre, categoria, precio > 0 y precios de apps validos
    private void validarProducto(ProductoDTO dto, Integer idActual) {
        if (dto == null || dto.getNombre() == null || dto.getNombre().isBlank()) {
            throw new NegocioException("Escribe el nombre del producto");
        }
        if (dto.getNombre().trim().length() > 100) {
            throw new NegocioException("El nombre no puede pasar de 100 letras");
        }
        if (dto.getDescripcion() != null && dto.getDescripcion().trim().length() > 255) {
            throw new NegocioException("La descripcion no puede pasar de 255 letras");
        }
        if (dto.getPrecio() == null || dto.getPrecio().signum() <= 0) {
            throw new NegocioException("El precio debe ser mayor a cero");
        }
        if (dto.getPrecioApps() != null && dto.getPrecioApps().signum() <= 0) {
            throw new NegocioException("El precio de apps debe ser mayor a cero");
        }
        leerUnidadVenta(dto.getUnidadVenta());
    }

    private UnidadVenta leerUnidadVenta(String unidad) {
        if (unidad == null || unidad.isBlank()) {
            return UnidadVenta.PIEZA;
        }
        try {
            return UnidadVenta.valueOf(unidad.trim().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new NegocioException("Unidad de venta no valida: usa PIEZA o KILO");
        }
    }

    private String limpiarDescripcion(String descripcion) {
        if (descripcion == null || descripcion.isBlank()) {
            return null;
        }
        return descripcion.trim();
    }

    // Valida las piezas de un paquete (combo): existen, activas, cantidad >= 1 y sin anidacion
    private Map<Integer, Integer> validarComponentes(Map<Integer, Integer> componentes, Integer idPaquete) {
        Map<Integer, Integer> limpios = new LinkedHashMap<>();
        if (componentes == null || componentes.isEmpty()) {
            return limpios;
        }
        if (idPaquete != null) {
            List<Producto> paquetesPadre = productoDAO.buscarPaquetesActivosConComponente(idPaquete);
            if (!paquetesPadre.isEmpty()) {
                throw new NegocioException("No se puede convertir en paquete porque forma parte del paquete "
                        + paquetesPadre.get(0).getNombre());
            }
        }
        for (Map.Entry<Integer, Integer> entrada : componentes.entrySet()) {
            Integer idComp = entrada.getKey();
            Integer cantidad = entrada.getValue();
            if (idComp == null || cantidad == null || cantidad <= 0) {
                throw new NegocioException("Cada pieza del paquete debe tener una cantidad mayor a cero");
            }
            if (idPaquete != null && idPaquete.equals(idComp)) {
                throw new NegocioException("Un paquete no puede incluirse a si mismo");
            }
            Producto pieza = productoDAO.buscarPorId(idComp);
            if (pieza == null || !pieza.isActivo()) {
                throw new NegocioException("No existe la pieza del paquete con id " + idComp);
            }
            if (pieza.esPaquete()) {
                throw new NegocioException("No se puede meter un paquete dentro de otro (" + pieza.getNombre() + ")");
            }
            limpios.put(idComp, cantidad);
        }
        return limpios;
    }

    // Busca la categoria y avisa con un mensaje claro si no existe
    private Categoria obtenerCategoria(int idCategoria) {
        Categoria categoria = categoriaDAO.buscarPorId(idCategoria);
        if (categoria == null) {
            throw new NegocioException("No existe la categoria " + idCategoria);
        }
        return categoria;
    }

    // Convierte la lista de ids de extras en los extras de verdad, avisando si alguno no existe
    private List<IngredienteExtra> buscarExtras(List<Integer> ids) {
        List<IngredienteExtra> extras = new ArrayList<>();
        if (ids != null) {
            Set<Integer> vistos = new LinkedHashSet<>();
            for (Integer idExtra : ids) {
                if (idExtra == null) {
                    throw new NegocioException("Hay un ingrediente extra invalido en la lista");
                }
                if (!vistos.add(idExtra)) {
                    continue;
                }
                IngredienteExtra extra = extraDAO.buscarPorId(idExtra);
                if (extra == null || !extra.isActivo()) {
                    throw new NegocioException("No existe el extra " + idExtra);
                }
                extras.add(extra);
            }
        }
        return extras;
    }

}
