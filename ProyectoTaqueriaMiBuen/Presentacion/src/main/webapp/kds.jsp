<%@page contentType="text/html" pageEncoding="UTF-8"%>
<%--
Monitor de cocina.
Muestra los detalles pendientes en el orden de la cola.
Solo pueden entrar COCINERO y ADMINISTRADOR (lo revisa FiltroSeguridad).
--%>
<% request.setAttribute("seccion", "cocina");%>
<!DOCTYPE html>
<html lang="es-MX">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Monitor de cocina - Taquería Mi Buen</title>
        <link rel="icon" href="assets/logo-mi-buen.png" type="image/png">
        <link rel="stylesheet" href="estilos.css?v=9">
    </head>
    <body data-terminal="1" class="pantalla-cocina">
        <%@include file="WEB-INF/partes/encabezado.jspf" %>

        <main class="workspace" id="main">
            <div class="page-title">
                <div class="title-copy">
                    <span class="title-icon"><img src="assets/asada.svg" alt="" width="30" height="30"></span>
                    <div>
                        <div class="eyebrow">Monitor de cocina</div>
                        <h1>Cola de preparación</h1>
                        <p>Toca COMANDA LISTA al despachar (o Empezar para marcarla en plancha).</p>
                    </div>
                </div>
                <div class="title-actions">
                    <span class="pill amber" id="totalPendientes">0 comandas · 0 platillos</span>
                    <span class="pill green" id="ultimaActualizacion">Sin actualizar</span>
                    <button class="btn secondary compact" type="button" id="btnRecientesCocina" onclick="abrirRecientes()">Recientes</button>
                    <button class="btn secondary compact" type="button" id="btnModoTvCocina" onclick="alternarModoTv()">Modo TV: Apagado</button>
                    <button class="btn secondary compact" type="button" id="btnSonidoCocina" onclick="alternarSonido()">Sonido: Sí</button>
                    <button class="btn danger compact" type="button" id="btnAgotadosCocina" onclick="abrirAgotados()">PRODUCTOS AGOTADOS</button>
                </div>
            </div>

            <div class="kds-barra-tv" id="barraModoTv" hidden>
                Modo manos libres · Las comandas se quitan cuando el mesero recoge, al cerrar cuenta o con la barra Espaciadora
            </div>

            <%-- Total por producto de todas las comandas abiertas, para cocinar en tanda --%>
            <div class="en-plancha" id="enPlancha"></div>
            <section class="cola-cocina" id="cola" aria-label="Detalles pendientes">
                <div class="empty">Cargando cola...</div>
            </section>
        </main>

        <%@include file="WEB-INF/partes/pie.jspf" %>
        <script src="js/comun.js?v=9"></script>
        <script src="js/kds.js?v=9"></script>
    </body>
</html>
