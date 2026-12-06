<%@page contentType="text/html" pageEncoding="UTF-8"%>
<%--
Cobro en caja.
Muestra la caja abierta y los pedidos que ya pidieron la cuenta.
Se puede abrir con cobro.jsp?pedido=8 para empezar a cobrar ese pedido.
Solo pueden entrar CAJERO y ADMINISTRADOR (lo revisa FiltroSeguridad).
Toda la lógica de la pantalla está en cobro.js.
--%>
<% request.setAttribute("seccion", "cobro");%>
<!DOCTYPE html>
<html lang="es-MX">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Cobro - Taquería Mi Buen</title>
        <link rel="icon" href="assets/logo-mi-buen.png" type="image/png">
        <link rel="stylesheet" href="estilos.css?v=9">
    </head>
    <body data-roles="<%= escHtml(session.getAttribute("roles")) %>" data-usuario="<%= escHtml(nombreUsuarioSesion(session)) %>" class="con-impresion-oficial">
        <%@include file="WEB-INF/partes/encabezado.jspf" %>

        <main class="workspace" id="main">
            <div class="page-title">
                <div class="title-copy">
                    <span class="title-icon"><img src="assets/brand.svg" alt="" width="30" height="30"></span>
                    <div>
                        <div class="eyebrow">Caja</div>
                        <h1>Cobro de pedidos</h1>
                        <p>Elige un pedido por cobrar, captura el pago y entrega el ticket.</p>
                    </div>
                </div>
                <div class="title-actions">
                    <button class="btn secondary compact" type="button" id="btnReimprimirTicket" onclick="reimprimirUltimoTicket()" hidden>Reimprimir último ticket</button>
                    <button class="btn danger compact" type="button" id="btnCerrarCaja" onclick="abrirModalCerrarCaja()" hidden>CERRAR CAJA / CORTE</button>
                    <span class="pill amber" id="totalPendientes">0 por cobrar</span>
                    <span class="pill" id="estadoCaja">Caja cerrada</span>
                </div>
            </div>

            <section class="card resumen-caja" id="resumenCaja" aria-label="Caja">
                <div class="empty">Cargando caja...</div>
            </section>

            <section class="cola-cobro" id="pendientes" aria-label="Pedidos por cobrar"></section>

            <section class="bloque-abiertos-caja" id="bloqueAbiertos" aria-label="Cuentas abiertas sin pedir cuenta" hidden>
                <div class="abiertos-caja-cabeza">
                    <div>
                        <h2>Cuentas abiertas (sin pedir cuenta)</h2>
                        <small class="muted" id="conteoAbiertos">0 cuentas abiertas</small>
                    </div>
                    <input id="buscarAbiertos" class="search-field search-compact" type="search" placeholder="Buscar mesa, cliente o folio..." oninput="filtrarAbiertos(this.value)">
                </div>
                <div class="cola-cobro" id="abiertos"></div>
            </section>

            <%-- Formato oficial de ticket térmico 80 mm solo visible al imprimir --%>
            <section class="ticket-impresion" id="ticketImpresion" aria-label="Ticket oficial de pago"></section>
        </main>

        <%@include file="WEB-INF/partes/pie.jspf" %>
        <script src="js/comun.js?v=9"></script>
        <script src="js/cobro.js?v=9"></script>
    </body>
</html>
