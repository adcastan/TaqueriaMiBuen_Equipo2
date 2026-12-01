<%@page contentType="text/html" pageEncoding="UTF-8"%>
<%--
Reporte de ventas (CU-09).
Resumen claro en palabras, tarjetas principales, grafica de barras solo cuando
se consulta mas de un dia/semana/mes o se compara, desglose tocable y productos mas vendidos.
Solo puede entrar el ADMINISTRADOR (lo revisa FiltroSeguridad).
--%>
<% request.setAttribute("seccion", "reportes");%>
<!DOCTYPE html>
<html lang="es-MX">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Reporte de ventas - Mi Buen</title>
        <link rel="icon" href="assets/logo-mi-buen.png" type="image/png">
        <link rel="stylesheet" href="estilos.css?v=3">
    </head>
    <body data-usuario="${sessionScope.usuario.nombre}">
        <%@include file="WEB-INF/partes/encabezado.jspf" %>

        <main class="workspace" id="main">
            <%-- Solo sale al imprimir (flujo 2.2.5) --%>
            <div class="encabezado-impresion" id="encabezadoImpresion"></div>

            <div class="page-title">
                <div class="title-copy">
                    <span class="title-icon"><img src="assets/asada.svg" alt="" width="30" height="30"></span>
                    <div>
                        <div class="eyebrow">Administración</div>
                        <h1>Reporte de ventas</h1>
                        <p>Consulta cuánto vendiste, cuáles fueron tus mejores días y qué platillos te dejaron más dinero.</p>
                    </div>
                </div>
                <div class="title-actions">
                    <button class="btn secondary compact" type="button" id="btnImprimir" onclick="imprimirReporte()" hidden>IMPRIMIR REPORTE</button>
                </div>
            </div>

            <section class="card filtro-reporte" aria-label="Periodo del reporte">
                <div class="filtro-fila">
                    <div class="field">
                        <label>Elige un periodo rápido</label>
                        <div class="rapidos">
                            <button class="chip" type="button" data-rapido="HOY" onclick="elegirRapido('HOY')">Hoy</button>
                            <button class="chip" type="button" data-rapido="SEMANA" onclick="elegirRapido('SEMANA')">Esta semana</button>
                            <button class="chip" type="button" data-rapido="MES" onclick="elegirRapido('MES')">Este mes</button>
                        </div>
                    </div>
                    <div class="field" id="campoFechas">
                        <label for="fechaInicio">O elige las fechas</label>
                        <div class="fechas">
                            <input id="fechaInicio" type="date" onchange="quitarRapido()">
                            <span>a</span>
                            <input id="fechaFin" type="date" onchange="quitarRapido()">
                        </div>
                    </div>
                </div>

                <div class="filtro-fila filtro-fila-acciones">
                    <div class="field">
                        <label for="agrupar">Ver ventas agrupadas por</label>
                        <select id="agrupar">
                            <option value="DIA">Por día</option>
                            <option value="SEMANA">Por semana</option>
                            <option value="MES">Por mes</option>
                        </select>
                    </div>
                    <label class="check-comparar">
                        <input id="comparar" type="checkbox">
                        Comparar contra el periodo anterior
                    </label>
                    <button class="btn primary" type="button" id="btnGenerar" onclick="generarReporte()">VER REPORTE</button>
                </div>
            </section>

            <div id="avisoReporte"></div>

            <div class="reporte" id="reporte">
                <div class="card empty"><strong>Elige el periodo</strong>Selecciona Hoy, Esta semana, Este mes o tus fechas y toca «VER REPORTE».</div>
            </div>
        </main>

        <%@include file="WEB-INF/partes/pie.jspf" %>
        <script src="js/comun.js"></script>
        <script src="js/reportes.js?v=3"></script>
    </body>
</html>
