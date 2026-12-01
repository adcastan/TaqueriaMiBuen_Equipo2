<%@page contentType="text/html" pageEncoding="UTF-8"%>
<%--
Administrar Menu (CU-01).
Permite al administrador agregar, modificar, marcar agotado y dar de baja productos,
complementos, paquetes, extras y categorias del menu.
Solo puede entrar el ADMINISTRADOR (lo revisa FiltroSeguridad).
--%>
<% request.setAttribute("seccion", "menu");%>
<!DOCTYPE html>
<html lang="es-MX">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Administrar menú - Mi Buen</title>
        <link rel="icon" href="assets/logo-mi-buen.png" type="image/png">
        <link rel="stylesheet" href="estilos.css?v=3">
    </head>
    <body>
        <%@include file="WEB-INF/partes/encabezado.jspf" %>

        <main class="workspace" id="main">
            <div class="page-title">
                <div class="title-copy">
                    <span class="title-icon"><img src="assets/taco.svg" alt="" width="30" height="30"></span>
                    <div>
                        <div class="eyebrow">Administración</div>
                        <h1>Administrar menú</h1>
                        <p>Agrega, edita o retira platillos, bebidas, paquetes, extras y precios del menú.</p>
                    </div>
                </div>
                <div class="title-actions">
                    <button class="btn secondary compact" type="button" onclick="abrirModalCategoria()">+ Categoría</button>
                    <button class="btn secondary compact" type="button" onclick="abrirModalExtra()">+ Extra</button>
                    <button class="btn primary" type="button" onclick="abrirModalProducto(null)">+ AGREGAR PRODUCTO</button>
                </div>
            </div>

            <section class="card barra-menu-admin" aria-label="Filtros del menú">
                <div class="filtros-menu-top">
                    <div class="rapidos" id="chipsCategorias"></div>
                    <input class="search-field" id="busquedaMenu" type="search" placeholder="Buscar producto por nombre..." oninput="dibujarProductos()">
                </div>
                <div class="resumen-menu-pills" id="resumenMenu"></div>
            </section>

            <section class="grid-menu-admin" id="listaProductos" aria-label="Productos del menú">
                <div class="card empty">Cargando menú...</div>
            </section>
        </main>

        <%@include file="WEB-INF/partes/pie.jspf" %>
        <script src="js/comun.js"></script>
        <script src="js/menu.js?v=3"></script>
    </body>
</html>
