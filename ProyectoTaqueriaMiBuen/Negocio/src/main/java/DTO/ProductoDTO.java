package DTO;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Datos que captura el administrador para registrar o modificar un producto del menu (CU-01).
 * @author Equipo 2
 */
public class ProductoDTO {

    private int idCategoria;
    private String nombre;
    private String descripcion;
    private BigDecimal precio;
    private BigDecimal precioApps;
    private String unidadVenta = "PIEZA";
    private boolean pasaPorParrilla = true;
    private boolean disponible = true;
    private List<Integer> idsExtras = new ArrayList<>();
    // Si es paquete: idProductoComponente -> cantidad de piezas
    private Map<Integer, Integer> componentes = new LinkedHashMap<>();

    public ProductoDTO() {
    }

    public ProductoDTO(int idCategoria, String nombre, String descripcion, BigDecimal precio) {
        this.idCategoria = idCategoria;
        this.nombre = nombre;
        this.descripcion = descripcion;
        this.precio = precio;
    }

    public int getIdCategoria() {
        return idCategoria;
    }

    public void setIdCategoria(int idCategoria) {
        this.idCategoria = idCategoria;
    }

    public String getNombre() {
        return nombre;
    }

    public void setNombre(String nombre) {
        this.nombre = nombre;
    }

    public String getDescripcion() {
        return descripcion;
    }

    public void setDescripcion(String descripcion) {
        this.descripcion = descripcion;
    }

    public BigDecimal getPrecio() {
        return precio;
    }

    public void setPrecio(BigDecimal precio) {
        this.precio = precio;
    }

    public BigDecimal getPrecioApps() {
        return precioApps;
    }

    public void setPrecioApps(BigDecimal precioApps) {
        this.precioApps = precioApps;
    }

    public String getUnidadVenta() {
        return unidadVenta;
    }

    public void setUnidadVenta(String unidadVenta) {
        this.unidadVenta = unidadVenta;
    }

    public boolean isPasaPorParrilla() {
        return pasaPorParrilla;
    }

    public void setPasaPorParrilla(boolean pasaPorParrilla) {
        this.pasaPorParrilla = pasaPorParrilla;
    }

    public boolean isDisponible() {
        return disponible;
    }

    public void setDisponible(boolean disponible) {
        this.disponible = disponible;
    }

    public List<Integer> getIdsExtras() {
        return idsExtras;
    }

    public void setIdsExtras(List<Integer> idsExtras) {
        this.idsExtras = idsExtras;
    }

    public Map<Integer, Integer> getComponentes() {
        return componentes;
    }

    public void setComponentes(Map<Integer, Integer> componentes) {
        this.componentes = componentes;
    }
}
