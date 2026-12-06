<%@page contentType="text/html" pageEncoding="UTF-8"%>
<%--
Reporte de ventas.
Diseñado para el dueño o administrador:
- Todos los filtros actualizan el reporte al instante con un solo toque.
- Pantalla compacta (mínimo scroll): totales, resumen claro en palabras,
  gráfica o lista en el mismo espacio, platillos más vendidos y desglose por tipo de venta.
--%>
<% request.setAttribute("seccion", "reportes");%>
<!DOCTYPE html>
<html lang="es-MX">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Reporte de ventas - Taquería Mi Buen</title>
        <link rel="icon" href="assets/logo-mi-buen.png" type="image/png">
        <link rel="stylesheet" href="estilos.css?v=9">
    </head>
    <body data-usuario="<%= escHtml(nombreUsuarioSesion(session)) %>" class="con-impresion-oficial">
        <%@include file="WEB-INF/partes/encabezado.jspf" %>

        <main class="workspace" id="main">
            <%-- Formato oficial dedicado solo para imprimir / guardar como PDF --%>
            <section class="documento-impresion" id="documentoImpresion" aria-label="Reporte oficial para impresión"></section>

            <div class="page-title compacto-titulo">
                <div class="title-copy">
                    <span class="title-icon"><img src="assets/asada.svg" alt="" width="28" height="28"></span>
                    <div>
                        <div class="eyebrow">Administración</div>
                        <h1>Reporte de ventas</h1>
                    </div>
                </div>
                <div class="title-actions">
                    <button class="btn secondary compact" type="button" id="btnImprimir" onclick="imprimirReporte()" hidden>IMPRIMIR</button>
                </div>
            </div>

            <section class="card filtro-reporte filtro-compacto" aria-label="Filtros del reporte">
                <div class="filtro-fila-compacta">
                    <div class="rapidos" role="group" aria-label="Periodo">
                        <button class="chip compact-chip" type="button" data-rapido="HOY" onclick="elegirRapido('HOY')">Hoy</button>
                        <button class="chip compact-chip" type="button" data-rapido="AYER" onclick="elegirRapido('AYER')">Ayer</button>
                        <button class="chip compact-chip" type="button" data-rapido="SEMANA" onclick="elegirRapido('SEMANA')">Esta semana</button>
                        <button class="chip compact-chip" type="button" data-rapido="MES" onclick="elegirRapido('MES')">Este mes</button>
                        <button class="chip compact-chip" type="button" data-rapido="MES_PASADO" onclick="elegirRapido('MES_PASADO')">Mes pasado</button>
                        <button class="chip compact-chip" type="button" data-rapido="FECHAS" onclick="mostrarFechasPersonalizadas()">Otras fechas</button>
                    </div>
                </div>

                <div class="filtro-fila-compacta filtro-controles">
                    <div class="fechas-inline" id="campoFechas" hidden>
                        <input id="fechaInicio" type="date" aria-label="Fecha inicio" onchange="alCambiarFechaManual()">
                        <span>a</span>
                        <input id="fechaFin" type="date" aria-label="Fecha fin" onchange="alCambiarFechaManual()">
                    </div>

                    <div class="control-inline">
                        <label for="origen">Ventas:</label>
                        <select id="origen" onchange="generarReporte()">
                            <option value="TODOS">Todas</option>
                            <option value="COMEDOR">Solo comedor</option>
                            <option value="LLEVAR">Solo para llevar</option>
                            <option value="APPS">Solo DiDi / Uber</option>
                        </select>
                    </div>

                    <div class="control-inline" id="wrapAgrupar">
                        <label for="agrupar">Ver:</label>
                        <select id="agrupar" onchange="generarReporte()">
                            <option value="DIA">Por día</option>
                            <option value="SEMANA">Por semana</option>
                            <option value="MES">Por mes</option>
                        </select>
                    </div>

                    <label class="check-comparar compact-check">
                        <input id="comparar" type="checkbox" onchange="generarReporte()">
                        Comparar con periodo anterior
                    </label>
                </div>
            </section>

            <div id="avisoReporte"></div>

            <div class="reporte" id="reporte">
                <div class="card empty">Cargando reporte...</div>
            </div>
        </main>

        <%@include file="WEB-INF/partes/pie.jspf" %>
        <script src="js/comun.js?v=9"></script>
        <script src="js/reportes.js?v=9"></script>
    </body>
</html>
