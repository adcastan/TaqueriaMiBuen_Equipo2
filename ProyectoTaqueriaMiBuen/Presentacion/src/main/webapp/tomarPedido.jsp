<%@page contentType="text/html" pageEncoding="UTF-8"%>
<%--
Toma de pedido.
Se abre de varias formas:
      tomarPedido.jsp?mesa=3              pedido local (si la mesa está ocupada carga su pedido)
      tomarPedido.jsp?mesa=3&separada=1   otra cuenta en una mesa ocupada
      tomarPedido.jsp?tipo=LLEVAR         pedido para llevar
      tomarPedido.jsp?tipo=DOMICILIO      pedido a domicilio (después de datosEntrega.jsp)
      tomarPedido.jsp?pedido=8            abrir un pedido que ya existe
Toda la lógica de la pantalla está en pedido.js.
--%>
<%
    String tipoPagina = request.getParameter("tipo");
    if ("LLEVAR".equals(tipoPagina)) {
        request.setAttribute("seccion", "llevar");
    } else if ("DOMICILIO".equals(tipoPagina)) {
        request.setAttribute("seccion", "domicilio");
    } else {
        request.setAttribute("seccion", "mesas");
    }
%>
<!DOCTYPE html>
<html lang="es-MX">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>Tomar pedido - Taquería Mi Buen</title>
        <link rel="icon" href="assets/logo-mi-buen.png" type="image/png">
        <link rel="stylesheet" href="estilos.css?v=9">
    </head>
    <body data-roles="<%= escHtml(session.getAttribute("roles")) %>" class="pagina-pedido con-impresion-oficial">
        <%@include file="WEB-INF/partes/encabezado.jspf" %>

        <main class="workspace" id="main">
            <div class="page-title">
                <div class="title-copy">
                    <span class="title-icon"><img src="assets/taco.svg" alt="" width="30" height="30"></span>
                    <div>
                        <div class="eyebrow" id="subtitulo">Toma de pedido</div>
                        <h1 id="titulo">Cargando...</h1>
                        <p>Agrega los productos, revisa el ticket y envía a cocina.</p>
                    </div>
                </div>
                <div class="title-actions">
                    <%-- Reabre la ventana "Abrir pedido" para corregir personas, nombre o canal --%>
                    <button class="btn secondary compact" id="btnCambiarDatos" type="button" onclick="abrirVentanaPedido(true)" hidden>Cambiar datos</button>
                    <a class="btn secondary compact" href="mesas.jsp">Volver a mesas</a>
                </div>
            </div>

            <div class="order-steps">
                <span><b>1</b> Agrega productos</span>
                <span><b>2</b> Revisa el pedido</span>
                <span><b>3</b> Envía a cocina</span>
            </div>

            <div class="order-layout">
                <section class="menu-panel" aria-label="Menú">
                    <div class="order-heading">
                        <strong id="destino">ORDENANDO</strong>
                        <small id="resumenPendientes">0 por enviar</small>
                    </div>

                    <!-- Aquí se guardan las personas y el nombre que se eligen en la ventana "Abrir pedido" -->
                    <div class="guest-count" id="bloquePersonas" hidden>
                        <label for="numeroPersonas">Comensales</label>
                        <input id="numeroPersonas" type="number" min="1" max="20" value="2">
                    </div>
                    <div class="card customer-form" id="bloqueCliente" hidden>
                        <div class="field">
                            <label for="nombreCliente">Nombre del cliente (para llamarlo cuando esté listo)</label>
                            <input id="nombreCliente" maxlength="100">
                        </div>
                    </div>
                    <div class="warning-bar" id="bloqueEntrega" hidden></div>

                    <div class="product-toolbar">
                        <div class="category-tabs" id="categorias" aria-label="Categorías"></div>
                        <input id="buscador" class="search-field" type="search" placeholder="Buscar producto..." oninput="filtrarProductos(this.value)">
                    </div>
                    <div class="products-grid" id="productos"></div>
                </section>

                <aside class="ticket" aria-label="Ticket del pedido">
                    <div class="ticket-header">
                        <div>
                            <h2 id="tituloTicket">TICKET</h2>
                            <small id="estadoTicket">Pendiente de enviar a cocina</small>
                        </div>
                        <span class="ticket-folio" id="folio">NUEVO</span>
                    </div>
                    <div class="ticket-items" id="lineasTicket"></div>
                    <div class="ticket-summary">
                        <div class="subtotal"><span id="textoSubtotal">0 productos</span><span id="subtotal">$0.00</span></div>
                        <div class="subtotal" id="lineaEnvio" hidden><span>Costo de envío</span><span id="costoEnvioTicket">$0.00</span></div>
                        <div class="ticket-total"><span>TOTAL<small>MXN</small></span><strong id="total">$0.00</strong></div>
                        <div class="ticket-actions" id="accionesTicket"></div>
                        <p class="ticket-note" id="notaTicket"></p>
                    </div>
                </aside>
            </div>
            <%-- Formato oficial de pre-cuenta térmica 80 mm solo visible al imprimir --%>
            <section class="ticket-impresion" id="ticketImpresion" aria-hidden="true"></section>
        </main>

        <%-- Barra fija abajo en tablet vertical / celular cuando hay productos por enviar --%>
        <div class="barra-pedido-movil" id="barraPedidoMovil" hidden>
            <div class="barra-pedido-resumen">
                <strong id="barraPedidoCuenta">0 por enviar</strong>
                <span id="barraPedidoTotal">$0.00</span>
            </div>
            <div class="barra-pedido-acciones">
                <button class="btn secondary compact" type="button" onclick="irAlTicket()">Ver cuenta</button>
                <button class="btn primary compact" type="button" id="barraPedidoEnviar" onclick="enviarACocina()">ENVIAR</button>
            </div>
        </div>

        <%@include file="WEB-INF/partes/pie.jspf" %>
        <script src="js/comun.js?v=9"></script>
        <script src="js/pedido.js?v=10"></script>
    </body>
</html>
