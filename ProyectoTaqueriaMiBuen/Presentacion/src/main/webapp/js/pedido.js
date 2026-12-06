/*
 * pedido.js - Script de tomarPedido.jsp.
 * Maneja el menú, la lista temporal de detalles y las acciones del pedido:
 * enviar a cocina, cambiar o quitar lo que sigue en cola, cerrar (pedir la
 * cuenta) y cancelar.
 *
 * Hay DOS listas:
 *   - pedidoActual.detalles: lo que ya está guardado en el servidor y ya se mandó
 *     a cocina, con su estado (en cola, en preparación, listo o cancelado).
 *   - detalles: lo "Nuevo", lo que el mesero está capturando y todavía no manda.
 * Al darle "Enviar a cocina" lo nuevo se manda como una ronda y pasa a la primera lista.
 *
 * Taquería Mi Buen · Punto de Venta
 */

// Los pedidos de DiDi Food y Uber Eats se cobran con el precio de apps
const CANALES_APP = ['DIDI_FOOD', 'UBER_EATS'];
// Nombres bonitos de cada canal para la pantalla
const NOMBRES_CANAL = {MESA: 'Mesa', MOSTRADOR: 'Mostrador', TELEFONO: 'Teléfono', WHATSAPP: 'WhatsApp',
    DIDI_FOOD: 'DiDi Food', UBER_EATS: 'Uber Eats'};
// Lo de kilo se ajusta de cuarto en cuarto con los botones + y -
const PASO_KILO = 0.25;
// Cada cuánto se vuelve a pedir el pedido para ver cómo va la cocina
const INTERVALO_REFRESCO = 3000;
const parametros = new URLSearchParams(window.location.search);
// Una cuenta puede tener varios roles; llegan como "CAJERO,MESERO"
const rolesUsuario = (document.body.dataset.roles || '').split(',');
const esCajero = rolesUsuario.includes('CAJERO') || rolesUsuario.includes('ADMINISTRADOR');

// Datos de la pantalla
let tipo = parametros.get('tipo') || 'LOCAL';      // LOCAL, LLEVAR o DOMICILIO
let idMesa = parametros.get('mesa') ? Number(parametros.get('mesa')) : null;
const cuentaSeparada = parametros.get('separada') === '1';
let menu = [];                 // categorías con productos (GET /api/menu)
let pedidoActual = null;       // pedido que ya está en la BD (si existe)
let detalles = [];             // detalles temporales que aún no se envían a cocina
let datosEntrega = null;       // solo para domicilio
let canal = 'MESA';            // por dónde llegó el pedido; decide el precio
let cuentasMesa = [];          // cuentas vivas de la mesa (si hay cuentas separadas)
let categoriaActiva = 'TODAS';
let textoBusqueda = '';

// Clave del envío que está en camino. Se conserva si falla la red para que
// "Reintentar" mande la misma y el servidor no duplique la comanda.
let claveEnvioPendiente = null;
let enviando = false;          // evita el doble clic en "Enviar a cocina"
let mutandoDetalle = false;    // evita doble clic en cambios de cantidad / acciones
let datosPedidoCapturados = false;
let editandoDatosPedido = false;
let ultimaFirmaPedido = null;  // evita reconstruir el ticket cada 3 s si nada cambió
let pendientesCocinaPrevios = null;
let listosCocinaPrevios = null;

function resumenParrillaPedido(p) {
    if (!p) return { pendientes: 0, listos: 0, total: 0 };
    const pendientes = Number(p.pendientesCocina || 0);
    const listos = Number(p.listosCocina || 0);
    const total = p.totalParrilla != null ? Number(p.totalParrilla || 0) : (pendientes + listos);
    return { pendientes, listos, total };
}

function sincronizarEstadoCocinaPrevio(p) {
    if (!p) {
        pendientesCocinaPrevios = null;
        listosCocinaPrevios = null;
        return;
    }
    const info = resumenParrillaPedido(p);
    pendientesCocinaPrevios = info.pendientes;
    listosCocinaPrevios = info.listos;
}

// Datos de la ventana para personalizar un producto
let productoElegido = null;
let cantidadElegida = 1;
let extrasElegidos = [];

// Textos y colores de cada estado de cocina
const ESTADOS_COCINA = {
    PENDIENTE: {texto: 'EN COLA', clase: ''},
    EN_PREPARACION: {texto: 'EN PREPARACIÓN', clase: 'amber'},
    LISTO: {texto: 'LISTO', clase: 'green'},
    CANCELADO: {texto: 'CANCELADO', clase: 'red'}
};

/**
 * Pide el menu a MenuServlet y dibuja las categorias y productos.
 */
async function cargarMenu() {
    menu = await api('api/menu');
    dibujarCategorias();
    dibujarProductos();
}

// Revisa si hay un pedido abierto que cargar (pedido existente o mesa ocupada)
async function cargarPedido() {
    if (parametros.get('pedido')) {
        pedidoActual = await api('api/pedidos?id=' + parametros.get('pedido'));
    } else if (idMesa !== null && !cuentaSeparada) {
        // Si la mesa esta libre el servlet regresa null
        pedidoActual = await api('api/pedidos?idMesa=' + idMesa);
    }
    if (pedidoActual) {
        tipo = pedidoActual.tipo;
        idMesa = pedidoActual.idMesa || null;
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
    }
    if (tipo === 'DOMICILIO' && !pedidoActual) {
        try {
            datosEntrega = JSON.parse(sessionStorage.getItem('datosEntrega') || 'null');
        } catch (e) {
            datosEntrega = null;
        }
        if (!datosEntrega) {
            window.location.href = 'datosEntrega.jsp';
            return;
        }
    }
    // El canal: el del pedido si ya existe; si es nuevo, el que toca segun el tipo
    if (pedidoActual) {
        canal = pedidoActual.canal;
    } else if (tipo === 'LLEVAR') {
        canal = parametros.get('canal') || 'MOSTRADOR';
    } else if (tipo === 'DOMICILIO') {
        canal = (datosEntrega && datosEntrega.canal) || 'TELEFONO';
    } else {
        canal = 'MESA';
    }
    await cargarCuentasMesa();
}

// Trae las cuentas vivas de la mesa para poder brincar entre cuentas separadas (RN-14)
async function cargarCuentasMesa() {
    cuentasMesa = [];
    if (tipo === 'LOCAL' && idMesa !== null) {
        try {
            cuentasMesa = await api('api/pedidos?cuentasMesa=' + idMesa);
        } catch (e) {
            cuentasMesa = [];
        }
    }
}

// true si el pedido viene de DiDi Food o Uber Eats
function esDeApp() {
    return CANALES_APP.includes(canal);
}

// Precio que se le cobra al cliente: el de apps si el pedido viene de una app
function precioDe(producto) {
    return esDeApp() ? Number(producto.precioApps) : Number(producto.precio);
}

// true si el producto se vende por kilo (acepta 0.25, 0.5, etc.)
function esKilo(producto) {
    return producto && producto.unidadVenta === 'KILO';
}

// Costo de envío del domicilio: el que ya tiene el pedido o el que se capturó
function costoEnvio() {
    if (tipo !== 'DOMICILIO')
        return 0;
    if (pedidoActual)
        return Number(pedidoActual.costoEnvio || 0);
    return Number((datosEntrega && datosEntrega.costoEnvio) || 0);
}

/**
 * Para llevar: el cajero indica por donde llego. Si cambia a una app, lo que
 * ya estaba capturado se vuelve a calcular con el precio de apps.
 */
function elegirCanal(nuevo) {
    canal = nuevo;
    for (const d of detalles) {
        d.precio = precioDe(buscarProducto(d.idProducto));
    }
    claveEnvioPendiente = null;
    dibujarCanales();
    dibujarProductos();
    dibujarTicket();
}

// Pinta los botones de canal (solo para un pedido para llevar nuevo)
function dibujarCanales() {
    const contenedor = document.getElementById('canales');
    if (!contenedor)
        return;
    const opciones = ['MOSTRADOR', 'TELEFONO', 'WHATSAPP', 'DIDI_FOOD', 'UBER_EATS'];
    contenedor.innerHTML = opciones.map(c =>
        '<button type="button" class="custom-option ' + (canal === c ? 'active' : '') + '" onclick="elegirCanal(\'' + c + '\')">'
                + NOMBRES_CANAL[c] + '</button>').join('')
            + (esDeApp() ? '<small class="muted">Se usa el precio de apps.</small>' : '');
}

/**
 * Cada pocos segundos se vuelve a pedir el pedido para que el mesero vea
 * cuando la cocina empieza o termina algo, sin tener que recargar.
 * No toca lo que esta capturando (la lista "detalles").
 */
async function refrescarPedido() {
    if (!pedidoActual || enviando || document.hidden) {
        return;
    }
    try {
        const actualizado = await api('api/pedidos?id=' + pedidoActual.idPedido);
        const firma = JSON.stringify(actualizado);
        if (firma !== ultimaFirmaPedido) {
            const infoNueva = resumenParrillaPedido(actualizado);
            const teniaPendientes = pendientesCocinaPrevios !== null && pendientesCocinaPrevios > 0;
            const avanzoCocina = teniaPendientes
                    && (infoNueva.pendientes < pendientesCocinaPrevios || infoNueva.listos > (listosCocinaPrevios || 0));

            ultimaFirmaPedido = firma;
            pedidoActual = actualizado;
            sincronizarEstadoCocinaPrevio(actualizado);
            dibujarTicket();

            if (avanzoCocina && actualizado.estado !== 'CANCELADO') {
                tocarCampanaNotificacion();
                if (infoNueva.pendientes === 0 && infoNueva.total > 0) {
                    mostrarAvisoExito('🔔 ¡Tu pedido ya está LISTO en parrilla!', 7000);
                } else {
                    mostrarAvisoExito('🔔 ¡Platillos listos en parrilla!', 6000);
                }
            }
        }
    } catch (e) {
        // Si se cae la red un ratito no pasa nada, en el siguiente intento se actualiza
    }
}

// ---------- Menu ----------

// Junta los productos de todas las categorias en una sola lista
function todosLosProductos() {
    const lista = [];
    for (const categoria of menu) {
        for (const producto of categoria.productos) {
            lista.push({...producto, categoria: categoria.nombre});
        }
    }
    return lista;
}

// Busca un producto del menu por su id
function buscarProducto(idProducto) {
    return todosLosProductos().find(p => p.idProducto === idProducto);
}

// Pinta los botones de categorías arriba de los productos
function dibujarCategorias() {
    const botones = ['TODAS', ...menu.map(c => c.nombre)];
    document.getElementById('categorias').innerHTML = botones.map(nombre =>
        '<button class="category-tab ' + (nombre === categoriaActiva ? 'active' : '') + '" '
                + 'data-categoria="' + escapar(nombre) + '" onclick="elegirCategoria(this.dataset.categoria)">'
                + escapar(nombre.toUpperCase()) + '</button>'
    ).join('');
}

// Cambia la categoría que se está viendo
function elegirCategoria(nombre) {
    categoriaActiva = nombre;
    dibujarCategorias();
    dibujarProductos();
}

// Se llama mientras el mesero escribe en el buscador
function filtrarProductos(texto) {
    textoBusqueda = texto.trim().toLowerCase();
    dibujarProductos();
}

// Cantidad acumulada de un producto en la lista temporal (por enviar)
function cantidadEnBorrador(idProducto) {
    let total = 0;
    for (const d of detalles) {
        if (d.idProducto === idProducto) {
            total += Number(d.cantidad || 0);
        }
    }
    return Math.round(total * 1000) / 1000;
}

// Pinta las tarjetas de productos según la categoría y lo que se buscó
function dibujarProductos() {
    const productos = todosLosProductos().filter(p =>
        (categoriaActiva === 'TODAS' || p.categoria === categoriaActiva)
                && p.nombre.toLowerCase().includes(textoBusqueda));

    const contenedor = document.getElementById('productos');
    const bloqueadoPorCobrar = Boolean(pedidoActual && pedidoActual.estado === 'POR_COBRAR');
    contenedor.classList.toggle('menu-bloqueado', bloqueadoPorCobrar);
    if (productos.length === 0) {
        contenedor.innerHTML = '<div class="empty">No hay productos con ese nombre</div>';
        return;
    }
    // Los agotados se muestran pero no se pueden elegir
    contenedor.innerHTML = productos.map(p => {
        const cant = p.disponible ? cantidadEnBorrador(p.idProducto) : 0;
        const badgeCant = cant > 0
                ? '<span class="product-qty-badge" aria-label="En pedido: ' + escapar(textoCantidad(cant, p.unidadVenta)) + '">'
                  + escapar(textoCantidad(cant, p.unidadVenta)) + '</span>'
                : '';
        return '<button class="product-card' + (cant > 0 ? ' en-pedido' : '') + '" ' + (p.disponible ? '' : 'disabled') + ' onclick="abrirPersonalizar(' + p.idProducto + ')">'
                + '<span class="product-badge">' + (p.disponible ? escapar(p.categoria) : 'AGOTADO') + '</span>'
                + badgeCant
                + '<strong class="product-price">' + dinero(precioDe(p)) + (esKilo(p) ? ' / kg' : '') + '</strong>'
                + '<span class="product-body">'
                + '<img class="product-photo" src="' + imagenProducto(p.categoria) + '" alt="" width="65" height="65">'
                + '<strong class="product-name">' + escapar(p.nombre) + '</strong>'
                + '<span class="product-description">' + escapar(p.piezas && p.piezas.length
                        ? 'Incluye: ' + p.piezas.join(' + ') : (p.descripcion || '')) + '</span>'
                + '</span>'
                + '<span class="product-add">' + (p.disponible ? 'TOCAR PARA AGREGAR' : 'NO DISPONIBLE') + '</span>'
                + '</button>';
    }).join('');
}

// ---------- Ventana para elegir cantidad, extras y nota ----------

// Al tocar un producto: si se puede personalizar abre la ventana, si no lo agrega directo
function abrirPersonalizar(idProducto) {
    if (!pedidoAbierto()) {
        mostrarAviso('Este pedido ya no acepta productos', true);
        return;
    }
    productoElegido = buscarProducto(idProducto);
    // Lo de kilo empieza en medio kilo; lo de pieza en 1
    cantidadElegida = esKilo(productoElegido) ? 0.5 : 1;
    extrasElegidos = [];
    // Flujo rápido: bebidas (sin nota y no por kilo) entran directo con 1 toque.
    // Lo de kilo siempre abre la ventana porque hay que indicar cuánto.
    if (!esProductoConNota(productoElegido) && !esKilo(productoElegido)) {
        const prodRapido = productoElegido;
        const idx = agregarDetalle(prodRapido.idProducto, 1);
        if (idx === -1) {
            return;
        }
        dibujarProductos();
        dibujarTicket();
        bajarAlFinalDelTicket();
        mostrarDeshacer('1 x ' + prodRapido.nombre + ' agregado', () => {
            const pos = detalles.findIndex(d => d.idProducto === prodRapido.idProducto && d.extras.length === 0 && !(d.notaCocina || ''));
            if (pos !== -1) {
                if (detalles[pos].cantidad > 1) {
                    detalles[pos].cantidad = Math.round((detalles[pos].cantidad - 1) * 1000) / 1000;
                } else {
                    detalles.splice(pos, 1);
                }
                claveEnvioPendiente = null;
                dibujarProductos();
                dibujarTicket();
            }
        });
        return;
    }
    dibujarPersonalizar();
}

// Solo lo que pasa por parrilla lleva nota de parrilla; bebidas y frijoles entran directo en 1 toque
function esProductoConNota(producto) {
    if (!producto) return false;
    if (producto.pasaPorParrilla === false) return false;
    const cat = (producto.categoria || '').toLowerCase();
    return !cat.includes('bebida') && !cat.includes('complemento');
}

// Pinta la ventana ultracompacta de cantidad y nota para parrilla (sin extras cobrados ni duplicados)
function dibujarPersonalizar() {
    const p = productoElegido;
    const notaAnterior = document.getElementById('notaCocina') ? document.getElementById('notaCocina').value : '';
    const bloqueNota = esProductoConNota(p)
            ? '<div class="field field-nota-parrilla"><label for="notaCocina">Nota para parrilla (opcional)</label>'
              + '<input id="notaCocina" maxlength="150" placeholder="Ej. bien picado, solo jugo, cebolla asada..." value="' + escapar(notaAnterior) + '" oninput="sincronizarChipsNota()">'
              + '<div class="notas-rapidas">' + NOTAS_RAPIDAS.map(n =>
                  '<button type="button" data-nota="' + escapar(n) + '" onclick="alternarNotaRapida(this.dataset.nota)">' + escapar(n) + '</button>').join('') + '</div>'
              + '</div>'
            : '';

    abrirModal(
            '<header class="modal-header modal-header-compact">'
            + '<span class="title-icon"><img src="' + imagenProducto(p.categoria) + '" alt="" width="30" height="30"></span>'
            + '<div><h2>' + escapar(p.nombre) + '</h2><p><strong>' + dinero(precioDe(p)) + (esKilo(p) ? ' el kilo' : ' c/u') + '</strong></p></div>'
            + '<button class="icon-btn" onclick="cerrarModal()" aria-label="Cerrar">X</button>'
            + '</header>'
            + '<div class="modal-body modal-body-compact">'
            + (esKilo(p) ? panelKilos() : panelPiezas())
            + bloqueNota
            + '</div>'
            + '<footer class="modal-footer modal-footer-compact">'
            + '<button class="btn secondary" onclick="cerrarModal()">CANCELAR</button>'
            + '<button class="btn primary con-total" onclick="confirmarProducto()">AGREGAR AL PEDIDO <strong id="subtotalModalProducto">' + dinero(importeElegido()) + '</strong></button>'
            + '</footer>');
    sincronizarChipsNota();
}

// Cantidad por piezas: botones grandes - y + (de 1 a 99) + chips multiplicadores rápidos x1..x5
function panelPiezas() {
    const rapidos = [1, 2, 3, 4, 5];
    return '<div class="quantity-panel"><div><strong>CANTIDAD</strong><small>Cuántas piezas se preparan</small></div>'
            + '<div class="large-qty">'
            + '<button type="button" id="btnCantidadMenos" onclick="cambiarCantidadElegida(-1)" ' + (cantidadElegida <= 1 ? 'disabled' : '') + '>-</button>'
            + '<span id="valorCantidadElegida">' + cantidadElegida + '<small>' + (cantidadElegida === 1 ? 'PIEZA' : 'PIEZAS') + '</small></span>'
            + '<button type="button" id="btnCantidadMas" onclick="cambiarCantidadElegida(1)" ' + (cantidadElegida >= 99 ? 'disabled' : '') + '>+</button>'
            + '</div>'
            + '<div class="chips-cantidad-rapida">'
            + rapidos.map(n =>
                '<button type="button" class="chip compact-chip' + (cantidadElegida === n ? ' on' : '') + '" data-cant-rapida="' + n + '" onclick="establecerCantidadElegida(' + n + ')">x' + n + '</button>'
            ).join('')
            + '</div></div>';
}

// Cantidad por kilo: botones rápidos de 1/4, 1/2 y 1 kg, y un campo para otra cantidad
function panelKilos() {
    const rapidos = [[0.25, '1/4 KG'], [0.5, '1/2 KG'], [1, '1 KG']];
    return '<div class="quantity-panel"><div><strong>CANTIDAD</strong><small>En kilos</small></div>'
            + '<div class="custom-options">' + rapidos.map(r =>
                '<button type="button" class="custom-option ' + (cantidadElegida === r[0] ? 'active' : '') + '" onclick="elegirKilos(' + r[0] + ')">' + r[1] + '</button>'
            ).join('') + '</div>'
            + '<div class="field"><label for="otrosKilos">Otra cantidad (kg)</label>'
            + '<input id="otrosKilos" type="number" inputmode="decimal" min="0.05" max="20" step="0.05" value="' + cantidadElegida + '" '
            + 'oninput="escribirKilos(this.value)" onchange="avisarKilos(this.value)"></div></div>';
}

// Notas 100% reales de parrilla en Taquería Mi Buen; un toque las agrega o quita
const NOTAS_RAPIDAS = ['Con todo', 'Sin repollo', 'Sin salsa', 'Sin jugo', 'Solo jugo', 'Bien picado', 'Cebolla asada', 'Bien dorada'];

function partesNota(texto) {
    return String(texto || '').split(',').map(s => s.trim()).filter(Boolean);
}

function sincronizarChipsNota() {
    const campo = document.getElementById('notaCocina');
    if (!campo) return;
    const partesLower = partesNota(campo.value).map(p => p.toLowerCase());
    document.querySelectorAll('.notas-rapidas button[data-nota]').forEach(btn => {
        btn.classList.toggle('active', partesLower.includes(btn.dataset.nota.toLowerCase()));
    });
}

// Agrega o quita la nota rápida del campo (toggle) sin pasarse de 150 letras
function alternarNotaRapida(texto) {
    const campo = document.getElementById('notaCocina');
    if (!campo) return;
    const partes = partesNota(campo.value);
    const idx = partes.findIndex(p => p.toLowerCase() === texto.toLowerCase());
    if (idx !== -1) {
        partes.splice(idx, 1);
    } else {
        partes.push(texto);
    }
    campo.value = partes.join(', ').slice(0, 150);
    sincronizarChipsNota();
}

// Actualiza solo cantidad y subtotal en el DOM del modal (sin reconstruir todo el modal)
function actualizarVistaCantidadPiezas() {
    const span = document.getElementById('valorCantidadElegida');
    if (span) {
        span.innerHTML = cantidadElegida + '<small>' + (cantidadElegida === 1 ? 'PIEZA' : 'PIEZAS') + '</small>';
    }
    const btnMenos = document.getElementById('btnCantidadMenos');
    if (btnMenos) btnMenos.disabled = cantidadElegida <= 1;
    const btnMas = document.getElementById('btnCantidadMas');
    if (btnMas) btnMas.disabled = cantidadElegida >= 99;
    document.querySelectorAll('[data-cant-rapida]').forEach(btn => {
        btn.classList.toggle('on', Number(btn.dataset.cantRapida) === cantidadElegida);
    });
    const subtotalEl = document.getElementById('subtotalModalProducto')
            || document.querySelector('#modal-root .modal-footer .btn.primary strong');
    if (subtotalEl) {
        subtotalEl.textContent = dinero(importeElegido());
    }
}

// Botones + y - de la ventana; la cantidad se queda entre 1 y 99 sin parpadeo
function cambiarCantidadElegida(cambio) {
    cantidadElegida = Math.max(1, Math.min(99, cantidadElegida + cambio));
    actualizarVistaCantidadPiezas();
}

// Chips rápidos x1..x5 sin reconstruir el modal
function establecerCantidadElegida(cantidad) {
    cantidadElegida = Math.max(1, Math.min(99, Number(cantidad) || 1));
    actualizarVistaCantidadPiezas();
}

// Elige los kilos (se redondea a gramos para no arrastrar decimales raros)
function elegirKilos(kilos) {
    if (!(kilos > 0) || kilos > 20) {
        mostrarAviso('Escribe una cantidad de 0.05 a 20 kg', true);
        return;
    }
    cantidadElegida = Math.round(kilos * 1000) / 1000;
    dibujarPersonalizar();
}
// Mientras escribe los kilos solo se actualiza el precio del boton, sin volver a dibujar la ventana.
// Si se redibuja, el primer toque en "Agregar al pedido" se pierde (ERR-04)
function escribirKilos(texto) {
    const kilos = Number(texto);
    if (kilos >= 0.05 && kilos <= 20) {
        cantidadElegida = Math.round(kilos * 1000) / 1000;
        const precio = document.querySelector('#modal-root .modal-footer .btn.primary strong');
        if (precio)
            precio.textContent = dinero(importeElegido());
    }
}
// Al salir del campo solo se avisa si los kilos no son validos (tampoco se redibuja).
function avisarKilos(texto) {
    const kilos = Number(texto);
    if (!(kilos >= 0.05 && kilos <= 20)) {
        mostrarAviso('Escribe una cantidad de 0.05 a 20 kg', true);
    }
}
// Prende o apaga un extra en la ventana sin reconstruir el modal
function alternarExtra(idExtra) {
    if (extrasElegidos.includes(idExtra)) {
        extrasElegidos = extrasElegidos.filter(id => id !== idExtra);
    } else {
        extrasElegidos.push(idExtra);
    }
    const btn = document.querySelector('#modal-root [data-extra-id="' + idExtra + '"]');
    if (btn) {
        btn.classList.toggle('active', extrasElegidos.includes(idExtra));
    }
    const subtotalEl = document.getElementById('subtotalModalProducto')
            || document.querySelector('#modal-root .modal-footer .btn.primary strong');
    if (subtotalEl) {
        subtotalEl.textContent = dinero(importeElegido());
    }
}

// (precio unitario + extras) x cantidad, la misma formula que usa Java
function importeElegido() {
    let precio = precioDe(productoElegido);
    for (const extra of productoElegido.extras) {
        if (extrasElegidos.includes(extra.idExtra))
            precio += extra.precio;
    }
    return precio * cantidadElegida;
}

// Pasa lo que se eligio en la ventana a la lista temporal del pedido
function confirmarProducto() {
    const nota = document.getElementById('notaCocina').value.trim();
    // Si escribieron los kilos y no le dieron Enter, se toma lo que dice el campo.
    const campoKilos = document.getElementById('otrosKilos');
    if (campoKilos && campoKilos.value !== '') {
        const kilos = Number(campoKilos.value);
        if (!(kilos >= 0.05 && kilos <= 20)) {
            mostrarAviso('Escribe una cantidad de 0.05 a 20 kg', true);
            return;
        }
        cantidadElegida = Math.round(kilos * 1000) / 1000;
    }
    const i = agregarDetalle(productoElegido.idProducto, cantidadElegida, nota, extrasElegidos);
    if (i === -1) {
        return;
    }
    cerrarModal();
    dibujarProductos();
    dibujarTicket();
    bajarAlFinalDelTicket();
    mostrarAviso(textoCantidad(cantidadElegida, productoElegido.unidadVenta) + ' x ' + productoElegido.nombre + ' agregado');
}

// El ticket tiene su propia barrita para desplazarse; al agregar algo se baja
// hasta el final para que el mesero vea lo que acaba de poner
function bajarAlFinalDelTicket() {
    const lista = document.getElementById('lineasTicket');
    lista.scrollTop = lista.scrollHeight;
}

// ---------- Lista temporal de detalles (lo "Nuevo") ----------

/**
 * Agrega un detalle temporal y regresa su posición en la lista.
 * Consolida automáticamente si ya existe un renglón igual (mismo producto,
 * sin extras y misma notaCocina) sumando la cantidad en lugar de duplicar renglones.
 */
function agregarDetalle(idProducto, cantidad, notaCocina = '', idsExtras = []) {
    const producto = buscarProducto(idProducto);
    const notaLimpia = (notaCocina || '').trim();
    const sinExtras = !idsExtras || idsExtras.length === 0;
    if (sinExtras) {
        const idxExistente = detalles.findIndex(d =>
            d.idProducto === idProducto && d.extras.length === 0 && (d.notaCocina || '') === notaLimpia && !d.agotado);
        if (idxExistente !== -1) {
            const nueva = Math.round((Number(detalles[idxExistente].cantidad) + Number(cantidad)) * 1000) / 1000;
            if (nueva > 99) {
                mostrarAviso('La cantidad máxima por producto es 99', true);
                return -1;
            }
            detalles[idxExistente].cantidad = nueva;
            claveEnvioPendiente = null;
            return idxExistente;
        }
    }
    detalles.push({
        idProducto: producto.idProducto,
        nombre: producto.nombre,
        precio: precioDe(producto),
        unidad: producto.unidadVenta,
        cantidad: cantidad,
        notaCocina: notaLimpia,
        extras: [],
        agotado: false
    });
    const idx = detalles.length - 1;
    if (!sinExtras) {
        for (const idExtra of idsExtras) {
            agregarExtra(idx, idExtra);
        }
    }
    claveEnvioPendiente = null;
    return idx;
}

// Quita un renglón de lo nuevo (todavía no se había mandado)
function quitarDetalle(i) {
    const quitado = detalles.splice(i, 1)[0];
    claveEnvioPendiente = null;
    dibujarProductos();
    dibujarTicket();
    // En vez de preguntar "¿Seguro?", se quita y se ofrece DESHACER por 5 segundos
    mostrarDeshacer('Se quitó ' + textoCantidad(quitado.cantidad, quitado.unidad) + ' x ' + quitado.nombre, () => {
        detalles.splice(Math.min(i, detalles.length), 0, quitado);
        claveEnvioPendiente = null;
        dibujarProductos();
        dibujarTicket();
    });
}

// Le pone un extra a un renglón de lo nuevo
function agregarExtra(i, idExtra) {
    const extra = buscarProducto(detalles[i].idProducto).extras.find(e => e.idExtra === idExtra);
    detalles[i].extras.push(extra);
}

// Botones + y - de un renglón nuevo; si llega a cero se quita
function cambiarCantidad(i, cambio) {
    // Lo de kilo sube y baja de cuarto en cuarto
    const paso = detalles[i].unidad === 'KILO' ? PASO_KILO : 1;
    const nueva = Math.round((detalles[i].cantidad + cambio * paso) * 1000) / 1000;
    if (nueva <= 0) {
        quitarDetalle(i);
        return;
    }
    if (nueva > 99) {
        mostrarAviso('La cantidad máxima por producto es 99', true);
        return;
    }
    detalles[i].cantidad = nueva;
    claveEnvioPendiente = null;
    dibujarProductos();
    dibujarTicket();
}

// (precio + extras) x cantidad de un renglon nuevo
function importeDetalle(d) {
    const costoExtras = d.extras.reduce((suma, e) => suma + e.precio, 0);
    return d.cantidad * (d.precio + costoExtras);
}

/**
 * Total = lo que ya se envio (sin cancelados, eso lo calcula el servidor)
 * + lo nuevo + envio si es a domicilio.
 */
function calcularTotal() {
    const enviado = pedidoActual ? pedidoActual.subtotal : 0;
    const nuevo = detalles.reduce((suma, d) => suma + importeDetalle(d), 0);
    return enviado + nuevo + costoEnvio();
}

// ---------- Ticket ----------

// true si el pedido todavia acepta productos (o si ni siquiera existe aun)
function pedidoAbierto() {
    return !pedidoActual || pedidoActual.estado === 'ABIERTO';
}

// Texto corto de a donde va el pedido: la mesa, para llevar o el domicilio
function textoDestino() {
    if (pedidoActual)
        return pedidoActual.destino;
    if (tipo === 'LOCAL')
        return 'Mesa ' + idMesa;
    if (tipo === 'LLEVAR')
        return 'Para llevar';
    return 'A domicilio: ' + (datosEntrega ? datosEntrega.nombreCliente : '');
}

// Pinta el titulo, el folio y los campos que pide cada tipo de pedido
function dibujarEncabezado() {
    // Si no es de mesa se agrega por donde llego (ej. "Para llevar: Ana - DiDi Food")
    const destino = textoDestino() + (canal !== 'MESA' ? ' - ' + NOMBRES_CANAL[canal] : '');
    document.getElementById('titulo').textContent = pedidoActual ? destino : 'Nuevo pedido: ' + destino;
    let subtitulo = cuentaSeparada ? 'Cuenta separada' : 'Nuevo pedido';
    if (pedidoActual) {
        subtitulo = 'Folio ' + pedidoActual.folio + (cuentaSeparada ? ' - cuenta separada' : '')
                + ' - abrio ' + (pedidoActual.abiertoPor || '')
                + (pedidoActual.modificadoPor ? ' - ultimo cambio: ' + pedidoActual.modificadoPor + ' ' + pedidoActual.horaModificacion : '');
    }
    // Arriba solo quién lo abrió y a qué hora; el folio va chico dentro del ticket
    if (pedidoActual) {
        subtitulo = (cuentaSeparada ? 'Cuenta separada · ' : '') + 'Abrió ' + (pedidoActual.abiertoPor || '') + ' · ' + (pedidoActual.hora || '');
    }
    document.getElementById('subtitulo').textContent = subtitulo;
    document.getElementById('destino').textContent = 'ORDENANDO: ' + destino.toUpperCase();
    document.getElementById('tituloTicket').textContent = 'Cuenta';
    document.getElementById('folio').textContent = pedidoActual ? pedidoActual.folio : 'NUEVO';

    // Las personas, el nombre y el canal se capturan en la ventana "Abrir pedido";
    // en la pantalla solo queda un resumen y el botón "Cambiar datos"
    document.getElementById('bloquePersonas').hidden = true;
    document.getElementById('bloqueCliente').hidden = true;
    const nuevoConVentana = !pedidoActual && (tipo === 'LOCAL' || tipo === 'LLEVAR');
    const btnCambiarDatos = document.getElementById('btnCambiarDatos');
    btnCambiarDatos.hidden = !nuevoConVentana;
    if (nuevoConVentana && tipo === 'LOCAL') {
        const textoPersonas = personasElegidas + (personasElegidas === 1 ? ' persona' : ' personas');
        document.getElementById('subtitulo').textContent = 'Comer aquí · ' + textoPersonas;
        btnCambiarDatos.textContent = textoPersonas + ' · Cambiar';
    } else if (nuevoConVentana) {
        const nombre = document.getElementById('nombreCliente').value.trim();
        document.getElementById('subtitulo').textContent = 'Para llevar' + (nombre ? ' · ' + nombre : '');
        btnCambiarDatos.textContent = 'Cambiar datos';
    }
    const entrega = pedidoActual && tipo === 'DOMICILIO' ? pedidoActual : datosEntrega;
    const bloqueEntrega = document.getElementById('bloqueEntrega');
    bloqueEntrega.hidden = tipo !== 'DOMICILIO' || !entrega;
    if (entrega) {
        bloqueEntrega.innerHTML = '<strong>Entregar a:</strong> ' + escapar(entrega.nombreCliente)
                + ' - Tel. ' + escapar(entrega.telefono) + '<br>' + escapar(entrega.direccion)
                + (entrega.referencias ? ' (' + escapar(entrega.referencias) + ')' : '')
                + '<br>Envío: ' + dinero(costoEnvio())
                + ' - Lo lleva: ' + (entrega.tipoRepartidor === 'EXTERNO' ? 'servicio externo' : 'empleado')
                + (entrega.repartidor ? ' (' + escapar(entrega.repartidor) + ')' : '');
    }
}

// Renglon de algo que ya esta en el servidor (ya se mando a cocina)
function lineaEnviada(d) {
    const extrasLista = extrasTextoDetalle(d);
    let descripcion = extrasLista.length ? 'Extras: ' + extrasLista.join(', ') : '';
    if (d.notaCocina)
        descripcion += (descripcion ? ' - ' : '') + 'Nota: ' + d.notaCocina;
    if (d.estado === 'CANCELADO' && d.motivoCancelacion)
        descripcion += (descripcion ? ' - ' : '') + 'Cancelado: ' + d.motivoCancelacion
                + (d.canceladoPor ? ' (' + d.canceladoPor + ')' : '');

    const estado = ESTADOS_COCINA[d.estado] || ESTADOS_COCINA.PENDIENTE;
    const etiqueta = '<span class="pill ' + estado.clase + '">' + estado.texto + '</span>';

    let botones = '';
    if (pedidoAbierto() && d.estado === 'PENDIENTE') {
        // Flujo 2.2.4: lo que sigue en cola se puede cambiar o quitar
        botones = '<div class="qty-control">'
                + '<button onclick="cambiarCantidadEnviada(' + d.idDetalle + ', ' + (Number(d.cantidad) - pasoDe(d.unidadVenta)) + ')" aria-label="Uno menos">-</button>'
                + '<span>' + textoCantidad(d.cantidad, d.unidadVenta) + '</span>'
                + '<button onclick="cambiarCantidadEnviada(' + d.idDetalle + ', ' + (Number(d.cantidad) + pasoDe(d.unidadVenta)) + ')" aria-label="Uno mas">+</button>'
                + '<button class="remove" onclick="confirmarQuitarEnviado(' + d.idDetalle + ')" aria-label="Quitar">x</button></div>';
    } else if (pedidoAbierto() && (d.estado === 'EN_PREPARACION' || d.estado === 'LISTO')) {
        // Flujo 2.2.10: ya se esta preparando; solo un cajero lo quita
        botones = '<button class="btn outline compact" onclick="abrirCancelarProducto(' + d.idDetalle + ')">CANCELAR</button>';
    }
    return '<div class="ticket-line' + (d.estado === 'CANCELADO' ? ' cancelled' : '') + '">'
            + '<div class="ticket-line-top"><strong>' + textoCantidad(d.cantidad, d.unidadVenta) + ' x ' + escapar(d.producto) + '</strong>' + etiqueta + '</div>'
            + (descripcion ? '<small>' + escapar(descripcion) + '</small>' : '')
            + '<div class="ticket-line-top"><strong>' + dinero(d.importe) + '</strong>' + botones + '</div>'
            + '</div>';
}

// Renglon de lo "Nuevo" que todavia no se manda
function lineaNueva(d, i) {
    let descripcion = d.extras.length ? 'Extras: ' + d.extras.map(e => e.nombre).join(', ') : '';
    if (d.notaCocina)
        descripcion += (descripcion ? ' - ' : '') + 'Nota: ' + d.notaCocina;
    const etiqueta = d.agotado
            ? '<span class="pill red">NO DISPONIBLE</span>'
            : '<span class="pill amber">NUEVO</span>';
    const botones = '<div class="qty-control">'
            + '<button onclick="cambiarCantidad(' + i + ', -1)" aria-label="Uno menos">-</button><span>' + textoCantidad(d.cantidad, d.unidad) + '</span>'
            + '<button onclick="cambiarCantidad(' + i + ', 1)" aria-label="Uno mas">+</button>'
            + '<button class="remove" onclick="quitarDetalle(' + i + ')" aria-label="Quitar">x</button></div>';
    return '<div class="ticket-line">'
            + '<div class="ticket-line-top"><strong>' + textoCantidad(d.cantidad, d.unidad) + ' x ' + escapar(d.nombre) + '</strong>' + etiqueta + '</div>'
            + (descripcion ? '<small>' + escapar(descripcion) + '</small>' : '')
            + '<div class="ticket-line-top"><strong>' + dinero(importeDetalle(d)) + '</strong>' + botones + '</div>'
            + '</div>';
}

/**
 * Arma el ticket agrupado por rondas (flujo 2.2.4 paso 2): primero lo que ya
 * se mando, ronda por ronda con la hora, y hasta abajo lo nuevo.
 */
function dibujarTicket() {
    dibujarEncabezado();
    const enviados = pedidoActual ? pedidoActual.detalles : [];
    const rondas = {};
    for (const d of enviados) {
        (rondas[d.ronda] = rondas[d.ronda] || []).push(d);
    }
    let html = '';
    for (const numero of Object.keys(rondas).map(Number).sort((a, b) => a - b)) {
        html += '<div class="ticket-round">RONDA ' + numero + ' - ' + escapar(rondas[numero][0].hora || '') + '</div>'
                + rondas[numero].map(lineaEnviada).join('');
    }
    if (detalles.length) {
        html += '<div class="ticket-round">POR ENVIAR</div>' + detalles.map(lineaNueva).join('');
    }
    // Al volver a pintar, la barrita del ticket se regresaría hasta arriba; se guarda dónde iba
    const lista = document.getElementById('lineasTicket');
    const posicion = lista.scrollTop;
    lista.innerHTML = html
            || '<div class="empty"><strong>El pedido empieza aquí</strong>Toca un producto del menú para agregarlo.</div>';
    lista.scrollTop = posicion;

    // Lo de kilo cuenta como un producto (no como 0.5 productos)
    const cuenta = (d, unidad) => unidad === 'KILO' ? 1 : Number(d.cantidad);
    const piezasEnviadas = enviados.filter(d => d.estado !== 'CANCELADO').reduce((s, d) => s + cuenta(d, d.unidadVenta), 0);
    const piezas = piezasEnviadas + detalles.reduce((s, d) => s + cuenta(d, d.unidad), 0);
    document.getElementById('textoSubtotal').textContent = piezas + (piezas === 1 ? ' producto' : ' productos');
    document.getElementById('subtotal').textContent = dinero(calcularTotal() - costoEnvio());
    document.getElementById('lineaEnvio').hidden = tipo !== 'DOMICILIO';
    // El monto del envío sale de lo que se capturó
    document.getElementById('costoEnvioTicket').textContent = dinero(costoEnvio());
    document.getElementById('total').textContent = dinero(calcularTotal());
    document.getElementById('resumenPendientes').textContent = detalles.length + ' por enviar';

    const estados = {ABIERTO: 'Abierto · en parrilla', POR_COBRAR: 'Por cobrar', PAGADO: 'Pagado', CANCELADO: 'Cancelado'};
    let textoEstadoTicket = 'Pendiente de enviar a parrilla';
    if (pedidoActual) {
        if (pedidoActual.estado === 'ABIERTO') {
            const infoP = resumenParrillaPedido(pedidoActual);
            if (infoP.total > 0 && infoP.pendientes === 0) {
                textoEstadoTicket = 'Abierto · ✓ Listo en parrilla';
            } else if (infoP.pendientes > 0) {
                textoEstadoTicket = 'Abierto · ' + infoP.pendientes + ' en parrilla';
            } else {
                textoEstadoTicket = 'Abierto';
            }
        } else {
            textoEstadoTicket = estados[pedidoActual.estado] || pedidoActual.estado;
        }
    }
    const estadoEl = document.getElementById('estadoTicket');
    estadoEl.textContent = textoEstadoTicket;
    estadoEl.classList.toggle('estado-parrilla-lista', Boolean(pedidoActual && pedidoActual.estado === 'ABIERTO'
            && resumenParrillaPedido(pedidoActual).total > 0 && resumenParrillaPedido(pedidoActual).pendientes === 0));

    // Atenúa el menú cuando el pedido está en POR_COBRAR hasta que se reabra
    const gridProductos = document.getElementById('productos');
    if (gridProductos) {
        gridProductos.classList.toggle('menu-bloqueado', Boolean(pedidoActual && pedidoActual.estado === 'POR_COBRAR'));
    }

    dibujarAcciones();
    actualizarBarraMovil();
}

function irAlTicket() {
    const ticketEl = document.querySelector('.ticket');
    if (ticketEl) {
        ticketEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
}

function actualizarBarraMovil() {
    const barra = document.getElementById('barraPedidoMovil');
    if (!barra) return;
    const mostrar = pedidoAbierto() && detalles.length > 0;
    barra.hidden = !mostrar;
    if (!mostrar) return;
    const hayAgotados = detalles.some(d => d.agotado);
    const elCuenta = document.getElementById('barraPedidoCuenta');
    const elTotal = document.getElementById('barraPedidoTotal');
    const btnEnviar = document.getElementById('barraPedidoEnviar');
    if (elCuenta) {
        elCuenta.textContent = detalles.length + (detalles.length === 1 ? ' por enviar' : ' por enviar');
    }
    if (elTotal) {
        elTotal.textContent = dinero(calcularTotal());
    }
    if (btnEnviar) {
        btnEnviar.disabled = enviando || hayAgotados;
        btnEnviar.textContent = enviando ? 'ENVIANDO...'
                : (pedidoActual ? 'RONDA ' + ((pedidoActual.rondas || 0) + 1) : 'ENVIAR');
    }
}

// Pinta los botones de abajo del ticket segun el estado del pedido y el rol
function dibujarAcciones() {
    let html = '';
    const hayAgotados = detalles.some(d => d.agotado);
    if (pedidoAbierto()) {
        const siguienteRonda = (pedidoActual ? (pedidoActual.rondas || 0) : 0) + 1;
        const etiquetaEnviar = enviando
                ? 'ENVIANDO...'
                : (pedidoActual
                        ? 'ENVIAR RONDA ' + siguienteRonda + (detalles.length ? ' (' + detalles.length + ')' : '')
                        : 'ENVIAR A COCINA' + (detalles.length ? ' (' + detalles.length + ')' : ''));
        // Flujo 2.2.8: sin productos nuevos o con agotados el botón queda apagado
        html += '<button class="btn primary full" id="botonEnviar" onclick="enviarACocina()" '
                + (detalles.length && !enviando && !hayAgotados ? '' : 'disabled') + '>'
                + etiquetaEnviar + '</button>';
        // Para llevar nuevo con permiso de caja: enviar a cocina y cobrar en un toque
        if (!pedidoActual && tipo === 'LLEVAR' && esCajero) {
            html += '<button class="btn amber full" id="botonEnviarYCobrar" onclick="enviarYCobrar()" '
                    + (detalles.length && !enviando && !hayAgotados ? '' : 'disabled') + '>'
                    + (enviando ? 'ENVIANDO...' : 'ENVIAR Y COBRAR') + '</button>';
        }
    }
    if (pedidoActual && (pedidoActual.estado === 'ABIERTO' || pedidoActual.estado === 'POR_COBRAR')
            && Number(pedidoActual.pendientesCocina || 0) > 0) {
        html += '<button class="btn secondary full btn-recoger-parrilla" id="btnRecogerParrilla" type="button" onclick="marcarRecogidoDeParrilla(this)">✓ YA LO RECOGÍ (QUITAR DE PARRILLA)</button>';
    }
    if (pedidoActual && pedidoActual.estado === 'ABIERTO') {
        // Ambar porque la mesa se pone ambar al pedir la cuenta
        html += '<button class="btn amber full" onclick="confirmarCerrar()" ' + (detalles.length ? 'disabled' : '') + '>PEDIR LA CUENTA</button>';
    }
    // El cajero o el administrador pueden ir directo a cobrar
    if (pedidoActual && pedidoActual.estado === 'POR_COBRAR' && esCajero) {
        html += '<a class="btn primary full" href="cobro.jsp?pedido=' + pedidoActual.idPedido + '">COBRAR PEDIDO</a>';
    }
    // Si el cliente pide algo más después de pedir la cuenta, se reabre en un toque
    if (pedidoActual && pedidoActual.estado === 'POR_COBRAR') {
        html += '<button class="btn secondary full" onclick="reabrirPedido(this)">AGREGAR MÁS PRODUCTOS (REABRIR)</button>';
    }
    // Lo que se usa poco (cambiar o juntar mesa, cuenta separada, cancelar) va en
    // una sola ventana de opciones: asi el ticket no se llena de botones
    if (pedidoActual && (pedidoActual.estado === 'ABIERTO' || pedidoActual.estado === 'POR_COBRAR')) {
        html += '<button class="btn secondary full" onclick="abrirOpciones()">MÁS OPCIONES</button>';
    }
    // Si la mesa tiene varias cuentas, botones para brincar de una a otra (RN-14)
    if (cuentasMesa.length > 1) {
        html += '<div class="ticket-round">CUENTAS DE ESTA MESA</div>' + cuentasMesa.map((c, n) =>
            '<a class="btn ' + (pedidoActual && c.idPedido === pedidoActual.idPedido ? 'primary' : 'outline') + ' full" '
                    + 'href="tomarPedido.jsp?pedido=' + c.idPedido + '">CUENTA ' + (n + 1) + ' - ' + dinero(c.total) + '</a>').join('');
    }

    document.getElementById('accionesTicket').innerHTML = html;

    let nota = 'Los productos nuevos se mandan a la cola de cocina al enviar.';
    if (pedidoAbierto() && detalles.length === 0)
        nota = 'Agrega al menos un producto';
    if (pedidoActual && pedidoActual.estado === 'POR_COBRAR')
        nota = 'El pedido ya pidió la cuenta. Puedes cobrarlo o reabrirlo para agregar más productos.';
    if (pedidoActual && pedidoActual.estado === 'PAGADO')
        nota = 'El pedido ya fue pagado.';
    if (pedidoActual && pedidoActual.estado === 'CANCELADO')
        nota = 'El pedido fue cancelado.';
    if (detalles.length && pedidoActual)
        nota = 'Envía los productos nuevos antes de cerrar el pedido.';
    if (hayAgotados)
        nota = 'Quita o cambia los productos marcados como no disponibles.';
    document.getElementById('notaTicket').textContent = nota;
}

// ---------- Campos obligatorios (flujo 2.2.9) ----------

// Pone el campo en rojo con su mensaje; con mensaje vacio lo regresa a la normalidad
function marcarCampo(idCampo, mensaje) {
    const campo = document.getElementById(idCampo);
    const contenedor = campo.closest('.field, .guest-count');
    let aviso = contenedor.querySelector('.field-error');
    if (!mensaje) {
        contenedor.classList.remove('invalid');
        if (aviso)
            aviso.remove();
        return;
    }
    contenedor.classList.add('invalid');
    if (!aviso) {
        aviso = document.createElement('small');
        aviso.className = 'field-error';
        contenedor.appendChild(aviso);
    }
    aviso.textContent = mensaje;
    campo.focus();
}

// Revisa lo que pide el subflujo "Tipar pedido" antes de mandar algo
function validarTipo() {
    if (pedidoActual) {
        return true;
    }
    if (tipo === 'LOCAL') {
        const personas = Number(document.getElementById('numeroPersonas').value);
        // Si algo falta se vuelve a abrir la ventana para completarlo
        if (!Number.isInteger(personas) || personas < 1 || personas > 20) {
            abrirVentanaPedido();
            return false;
        }
    }
    if (tipo === 'LLEVAR' && document.getElementById('nombreCliente').value.trim() === '') {
        abrirVentanaPedido();
        return false;
    }
    return true;
}

// ---------- Acciones con el servidor ----------

// Convierte la lista temporal a la forma de DetalleDTO que espera Java
function detallesParaEnviar() {
    return detalles.map(d => ({
            idProducto: d.idProducto,
            cantidad: d.cantidad,
            notaCocina: d.notaCocina,
            idsExtras: d.extras.map(e => e.idExtra)
        }));
}

/**
 * Si el pedido es nuevo hace POST /api/pedidos con el PedidoDTO.
 * Si ya existe hace POST /api/pedidos/{id}/detalles solo con lo nuevo.
 * En los dos casos se manda la claveEnvio: si la red falla y se reintenta,
 * va la misma clave y el servidor no duplica nada.
 */
async function enviarACocina() {
    if (detalles.length === 0) {
        mostrarAviso('Agrega al menos un producto', true);
        return;
    }
    if (detalles.some(d => d.agotado)) {
        mostrarAviso('Quita los productos marcados como no disponibles', true);
        return;
    }
    if (enviando || !validarTipo()) {
        return;
    }
    if (!claveEnvioPendiente) {
        claveEnvioPendiente = nuevaClaveEnvio();
    }
    enviando = true;
    dibujarAcciones();
    actualizarBarraMovil();
    let resultado;
    try {
        if (pedidoActual) {
            resultado = await api('api/pedidos/' + pedidoActual.idPedido + '/detalles', 'POST',
                    {detalles: detallesParaEnviar(), claveEnvio: claveEnvioPendiente});
        } else {
            const pedidoDTO = {tipo: tipo, canal: canal, cuentaSeparada: cuentaSeparada, detalles: detallesParaEnviar(),
                claveEnvio: claveEnvioPendiente};
            if (tipo === 'LOCAL') {
                pedidoDTO.idMesa = idMesa;
                pedidoDTO.numeroPersonas = Number(document.getElementById('numeroPersonas').value);
            } else if (tipo === 'LLEVAR') {
                pedidoDTO.nombreCliente = document.getElementById('nombreCliente').value.trim();
            } else {
                // Trae nombre, teléfono, dirección, referencias, canal, costo de envío y repartidor
                Object.assign(pedidoDTO, datosEntrega);
            }
            resultado = await api('api/pedidos', 'POST', pedidoDTO);
            sessionStorage.removeItem('datosEntrega');
            // Se cambia la dirección para que al recargar se abra el pedido creado
            history.replaceState(null, '', 'tomarPedido.jsp?pedido=' + resultado.idPedido);
        }
    } catch (e) {
        enviando = false;
        manejarErrorDeEnvio(e);
        return;
    }

    enviando = false;
    claveEnvioPendiente = null;
    detalles = [];
    dibujarProductos();
    try {
        pedidoActual = await api('api/pedidos?id=' + resultado.idPedido);
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
    } catch (e) {
        dibujarTicket();
        mostrarAviso('Comanda enviada (folio ' + resultado.folio + '), pero falló al refrescar. Recarga la pantalla.', true);
        return;
    }
    dibujarTicket();
    if (!resultado.kdsConectado) {
        // Flujo alterno: el monitor de cocina no responde
        mostrarAviso('Error de conexión con cocina: se imprimió un ticket de respaldo. Folio ' + resultado.folio, true);
    } else {
        const rondaEnviada = pedidoActual.rondas || 1;
        mostrarAvisoExito('Enviado a parrilla · Ronda ' + rondaEnviada);
    }
}

/**
 * Manos libres para parrilla: el mesero marca que ya recogió los platillos
 * (POST /api/pedidos/{id}/entregar) y los quita del monitor de cocina sin que el parrillero toque la pantalla.
 */
async function marcarRecogidoDeParrilla(btn) {
    if (!pedidoActual || mutandoDetalle) return;
    mutandoDetalle = true;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'QUITANDO DE PARRILLA...';
    }
    try {
        pedidoActual = await api('api/pedidos/' + pedidoActual.idPedido + '/entregar', 'POST', {});
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
        dibujarTicket();
        mostrarAvisoExito('✓ Comanda recogida y quitada de parrilla');
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = '✓ YA LO RECOGÍ (QUITAR DE PARRILLA)';
        }
    } finally {
        mutandoDetalle = false;
    }
}

/**
 * Para llevar nuevo (cajero/admin): crea el pedido, lo pasa a POR_COBRAR y abre cobro.jsp directo.
 */
async function enviarYCobrar() {
    if (detalles.length === 0) {
        mostrarAviso('Agrega al menos un producto', true);
        return;
    }
    if (detalles.some(d => d.agotado)) {
        mostrarAviso('Quita los productos marcados como no disponibles', true);
        return;
    }
    if (enviando || !validarTipo()) {
        return;
    }
    if (!claveEnvioPendiente) {
        claveEnvioPendiente = nuevaClaveEnvio();
    }
    enviando = true;
    dibujarAcciones();
    actualizarBarraMovil();
    let resultado;
    try {
        const pedidoDTO = {
            tipo: tipo,
            canal: canal,
            cuentaSeparada: cuentaSeparada,
            nombreCliente: document.getElementById('nombreCliente').value.trim(),
            detalles: detallesParaEnviar(),
            claveEnvio: claveEnvioPendiente
        };
        resultado = await api('api/pedidos', 'POST', pedidoDTO);
        history.replaceState(null, '', 'tomarPedido.jsp?pedido=' + resultado.idPedido);
    } catch (e) {
        enviando = false;
        manejarErrorDeEnvio(e);
        return;
    }

    claveEnvioPendiente = null;
    detalles = [];
    try {
        await api('api/pedidos/' + resultado.idPedido + '/cerrar', 'POST', {});
        enviando = false;
        window.location.href = 'cobro.jsp?pedido=' + resultado.idPedido;
    } catch (e) {
        enviando = false;
        try {
            pedidoActual = await api('api/pedidos?id=' + resultado.idPedido);
            ultimaFirmaPedido = JSON.stringify(pedidoActual);
        } catch (err) {
            // Ignorar error secundario
        }
        dibujarProductos();
        dibujarTicket();
        mostrarAviso('Se envió a cocina, pero no se pudo pasar a cobro: ' + e.message, true);
    }
}

/**
 * Reabre una cuenta en POR_COBRAR -> ABIERTO para agregar más rondas.
 */
async function reabrirPedido(btn) {
    if (!pedidoActual || mutandoDetalle) return;
    mutandoDetalle = true;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'REABRIENDO...';
    }
    try {
        pedidoActual = await api('api/pedidos/' + pedidoActual.idPedido + '/reabrir', 'POST', {});
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
        dibujarProductos();
        dibujarTicket();
        mostrarAviso('Cuenta reabierta. Ya puedes agregar más productos.');
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'AGREGAR MÁS PRODUCTOS (REABRIR)';
        }
    } finally {
        mutandoDetalle = false;
    }
}

// Decide qué hacer si el envío falló: sin red, producto agotado, mesa ocupada u otro error
function manejarErrorDeEnvio(e) {
    if (e.sinConexion) {
        // Se conserva todo en pantalla y se ofrece reintentar con la misma clave
        dibujarAcciones();
        abrirModal('<div class="modal-basic"><h2>Sin conexión</h2>'
                + '<p>Sin conexión. El pedido no se ha enviado. Lo que capturaste sigue aquí.</p>'
                + '<button class="btn primary full" onclick="cerrarModal(); enviarACocina()">REINTENTAR</button>'
                + '<button class="btn secondary full" onclick="cerrarModal()">CANCELAR</button></div>');
        return;
    }
    if (e.estado === 409 && e.datos && e.datos.productosNoDisponibles) {
        // Se marcan los agotados y se recarga el menú para que ya no aparezcan
        const agotados = e.datos.productosNoDisponibles;
        for (const d of detalles) {
            d.agotado = agotados.includes(d.idProducto);
        }
        claveEnvioPendiente = null;
        cargarMenu().catch(() => {
        });
        dibujarTicket();
        mostrarAviso(e.message, true);
        return;
    }
    if (e.estado === 409) {
        mostrarAviso('La mesa ya fue ocupada por otro mesero. Regresa al mapa de mesas o abre cuenta separada.', true);
    } else {
        mostrarAviso(e.message, true);
    }
    dibujarAcciones();
}

// ---------- Modificar lo que ya se envió ----------

// Cambia en el servidor la cantidad de algo que sigue en cola
async function cambiarCantidadEnviada(idDetalle, cantidad) {
    if (cantidad <= 0) {
        confirmarQuitarEnviado(idDetalle);
        return;
    }
    if (mutandoDetalle) return;
    mutandoDetalle = true;
    try {
        pedidoActual = await api('api/pedidos/' + pedidoActual.idPedido + '/detalles/' + idDetalle + '/cantidad',
                'POST', {cantidad: cantidad});
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
        dibujarTicket();
    } catch (e) {
        mostrarAviso(e.message, true);
        refrescarPedido();
    } finally {
        mutandoDetalle = false;
    }
}

// Pregunta antes de quitar algo que ya estaba en la cola de cocina
function confirmarQuitarEnviado(idDetalle) {
    const d = pedidoActual.detalles.find(x => x.idDetalle === idDetalle);
    abrirModal('<div class="modal-basic"><h2>Quitar producto</h2>'
            + '<p>Se quita <strong>' + textoCantidad(d.cantidad, d.unidadVenta) + ' x ' + escapar(d.producto) + '</strong> y se saca de la cola de cocina.</p>'
            + '<button class="btn danger full" onclick="quitarEnviado(' + idDetalle + ', this)">SÍ, QUITAR</button>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
}

// Quita en el servidor algo que seguía en cola
async function quitarEnviado(idDetalle, btn) {
    if (mutandoDetalle) return;
    mutandoDetalle = true;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'QUITANDO...';
    }
    try {
        pedidoActual = await api('api/pedidos/' + pedidoActual.idPedido + '/detalles/' + idDetalle + '/quitar', 'POST', {});
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
        cerrarModal();
        dibujarTicket();
        mostrarAviso('Producto quitado de la cocina');
    } catch (e) {
        cerrarModal();
        mostrarAviso(e.message, true);
        refrescarPedido();
    } finally {
        mutandoDetalle = false;
    }
}

// Campo de PIN que se agrega a las ventanas cuando quien esta en sesion es mesero
/**
 * Teclado de PIN en pantalla para que autorice un cajero o administrador.
 * Solo aparece si quien cancela es mesero; si es cajero o administrador
 * el mismo autoriza y no se le pide nada (RN-03).
 */
function campoPin() {
    if (esCajero) {
        return '';
    }
    const teclas = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Borrar', '0', ''];
    return '<div class="field"><label>PIN de cajero o administrador</label>'
            + '<input id="pinAutoriza" type="hidden" value="">'
            + '<div class="pin-puntos" id="pinPuntos"><span></span><span></span><span></span><span></span></div>'
            + '<div class="teclado-pin">' + teclas.map(t => t === ''
                        ? '<span></span>'
                        : '<button type="button" onclick="teclaPin(\'' + t + '\')">' + t + '</button>').join('') + '</div></div>';
}

// Una tecla del teclado de PIN: agrega el numero o borra el ultimo
function teclaPin(tecla) {
    const campo = document.getElementById('pinAutoriza');
    if (tecla === 'Borrar') {
        campo.value = campo.value.slice(0, -1);
    } else if (campo.value.length < 4) {
        campo.value += tecla;
    }
    // Se pintan los puntitos llenos, sin mostrar los numeros
    document.querySelectorAll('#pinPuntos span').forEach((p, n) => p.classList.toggle('lleno', n < campo.value.length));
    marcarCampo('pinAutoriza', '');
}

// Lo que se escribio en el teclado de PIN, o null si no hay teclado
function leerPin() {
    const campo = document.getElementById('pinAutoriza');
    return campo ? campo.value.trim() : null;
}

// Ventana para cancelar un producto que ya se está preparando o ya salió listo
function abrirCancelarProducto(idDetalle) {
    const d = pedidoActual.detalles.find(x => x.idDetalle === idDetalle);
    const estadoTexto = d.estado === 'LISTO' ? 'ya fue marcado como listo' : 'ya se está preparando';
    abrirModal('<div class="modal-basic"><h2>Cancelar producto</h2>'
            + '<p><strong>' + textoCantidad(d.cantidad, d.unidadVenta) + ' x ' + escapar(d.producto) + '</strong> ' + estadoTexto + '. '
            + 'Solo un cajero puede quitarlo y queda anotado el motivo.</p>'
            + '<div class="field"><label>Motivo</label><input id="motivoProducto" type="hidden" value="">'
            + '<div class="custom-options">' + MOTIVOS_CANCELACION.map(m =>
                '<button type="button" class="custom-option" data-motivo-prod="' + escapar(m) + '" onclick="elegirMotivoProducto(this.dataset.motivoProd)">' + escapar(m) + '</button>').join('')
            + '</div></div>'
            + '<div class="field" id="campoOtroProd" hidden><label for="motivoProductoOtro">Escribe el motivo</label>'
            + '<input id="motivoProductoOtro" maxlength="100" placeholder="Ej. el cliente ya no lo quiso"></div>'
            + campoPin()
            + '<button class="btn danger full" onclick="cancelarProducto(' + idDetalle + ', this)">CANCELAR PRODUCTO</button>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
}

function elegirMotivoProducto(motivo) {
    document.getElementById('motivoProducto').value = motivo;
    document.querySelectorAll('[data-motivo-prod]').forEach(b => b.classList.toggle('active', b.dataset.motivoProd === motivo));
    document.getElementById('campoOtroProd').hidden = motivo !== 'Otro';
    marcarCampo('motivoProducto', '');
}

// Manda la cancelación del producto con su motivo y el PIN
async function cancelarProducto(idDetalle, btn) {
    const elegido = document.getElementById('motivoProducto').value.trim();
    if (!elegido) {
        marcarCampo('motivoProducto', 'Elige un motivo');
        return;
    }
    const otro = document.getElementById('motivoProductoOtro').value.trim();
    if (elegido === 'Otro' && !otro) {
        marcarCampo('motivoProductoOtro', 'Campo obligatorio');
        return;
    }
    const motivo = elegido + (otro ? ': ' + otro : '');
    if (!esCajero && !leerPin()) {
        marcarCampo('pinAutoriza', 'Campo obligatorio');
        return;
    }
    if (mutandoDetalle) return;
    mutandoDetalle = true;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'CANCELANDO...';
    }
    try {
        pedidoActual = await api('api/pedidos/' + pedidoActual.idPedido + '/detalles/' + idDetalle + '/cancelar',
                'POST', {motivo: motivo, pin: leerPin()});
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
        cerrarModal();
        dibujarTicket();
        mostrarAviso('Producto cancelado');
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'CANCELAR PRODUCTO';
        }
    } finally {
        mutandoDetalle = false;
    }
}

// ---------- Cerrar y cancelar el pedido ----------

// Ventana de confirmación antes de pedir la cuenta
function confirmarCerrar() {
    const activos = pedidoActual.detalles.filter(d => d.estado !== 'CANCELADO');
    const pendientes = pedidoActual.pendientesCocina || 0;
    // Resumen corto de lo que se va a cobrar, para revisarlo con el cliente
    const lineas = activos.map(d => '<div><span>' + textoCantidad(d.cantidad, d.unidadVenta) + ' x ' + escapar(d.producto)
                + (d.cortesia ? ' (cortesía)' : '') + '</span><strong>' + dinero(d.importe) + '</strong></div>').join('');
    let avisoParrilla = '';
    if (pendientes) {
        avisoParrilla = tipo === 'LLEVAR'
                ? '<p class="warning-bar">Los productos seguirán preparándose en parrilla aunque se cobre ahorita.</p>'
                : '<p class="warning-bar">Faltan ' + pendientes + (pendientes === 1 ? ' producto' : ' productos') + ' en la parrilla. Revisa con el parrillero antes de pedir la cuenta.</p>';
    }
    abrirModal(
            '<div class="modal-basic"><h2>Pedir la cuenta - ' + escapar(textoDestino()) + '</h2>'
            + '<div class="resumen-lineas">' + lineas + '</div>'
            + '<div class="total-grande"><span>TOTAL</span><strong>' + dinero(calcularTotal()) + '</strong></div>'
            + avisoParrilla
            + '<p>El pedido pasa a <strong>por cobrar</strong>. Si piden algo más después, podrás reabrirlo.</p>'
            + '<button class="btn amber full" onclick="cerrarPedido(this)">PEDIR LA CUENTA</button>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
}

// Extrae nombres de extras de un detalle (strings u objetos)
function extrasTextoDetalle(d) {
    return (d.extras || []).map(e => typeof e === 'string' ? e : (e && e.nombre ? e.nombre : '')).filter(Boolean);
}

/**
 * POST /api/pedidos/{id}/cerrar, arma la pre-cuenta térmica de 80 mm
 * y muestra el modal con el total a pagar.
 */
async function cerrarPedido(btn) {
    if (mutandoDetalle) return;
    mutandoDetalle = true;
    if (btn) {
        btn.disabled = true;
        btn.textContent = 'PIDIENDO CUENTA...';
    }
    try {
        pedidoActual = await api('api/pedidos/' + pedidoActual.idPedido + '/cerrar', 'POST', {});
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        sincronizarEstadoCocinaPrevio(pedidoActual);
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) {
            btn.disabled = false;
            btn.textContent = 'PEDIR LA CUENTA';
        }
        mutandoDetalle = false;
        return;
    }
    mutandoDetalle = false;
    dibujarTicket();

    const fechaHora = new Date().toLocaleString('es-MX');
    const items = (pedidoActual.detalles || []).filter(d => d.estado !== 'CANCELADO');
    const destinoCanal = pedidoActual.destino
            + (pedidoActual.canal && pedidoActual.canal !== 'MESA' && NOMBRES_CANAL[pedidoActual.canal]
                    ? ' · ' + NOMBRES_CANAL[pedidoActual.canal] : '');

    // Arma la PRE-CUENTA térmica oficial de 80 mm para window.print()
    const filasTicket = items.map(d => {
        const cant = textoCantidad(d.cantidad, d.unidadVenta);
        const extras = extrasTextoDetalle(d);
        const extrasTk = extras.length ? '<div class="tk-extras">+ ' + escapar(extras.join(', ')) + '</div>' : '';
        const nombre = escapar(d.producto) + (d.cortesia ? ' (CORTESÍA)' : '') + extrasTk;
        return '<tr><td>' + escapar(cant) + '</td><td>' + nombre + '</td><td class="num">' + dinero(d.importe) + '</td></tr>';
    }).join('');
    const filaEnvioTk = Number(pedidoActual.costoEnvio || 0) > 0
            ? '<tr><td>1</td><td>Costo de envío</td><td class="num">' + dinero(pedidoActual.costoEnvio) + '</td></tr>' : '';
    const filaDescTk = Number(pedidoActual.descuento || 0) > 0
            ? '<tr><td></td><td>Descuento</td><td class="num">-' + dinero(pedidoActual.descuento) + '</td></tr>' : '';

    const contTicket = document.getElementById('ticketImpresion');
    if (contTicket) {
        contTicket.innerHTML =
                '<div class="tk-cabeza">'
                + '  <img src="assets/logo-mi-buen.png" alt="Taquería Mi Buen" width="48" height="48">'
                + '  <h2>TAQUERÍA MI BUEN</h2>'
                + '  <p>Col. Campanario · Cd. Obregón, Son.</p>'
                + '  <p class="tk-sub">PRE-CUENTA</p>'
                + '</div>'
                + '<div class="tk-sep"></div>'
                + '<div class="tk-meta">'
                + '  <div><span>Folio:</span><strong>' + escapar(pedidoActual.folio) + '</strong></div>'
                + '  <div><span>Fecha:</span><span>' + escapar(fechaHora) + '</span></div>'
                + '  <div><span>Pedido:</span><span>' + escapar(destinoCanal) + '</span></div>'
                + '</div>'
                + '<div class="tk-sep"></div>'
                + '<table class="tk-tabla"><thead><tr><th>Cant</th><th>Concepto</th><th class="num">Importe</th></tr></thead>'
                + '<tbody>' + filasTicket + filaEnvioTk + filaDescTk + '</tbody></table>'
                + '<div class="tk-sep"></div>'
                + '<div class="tk-totales">'
                + '  <div class="tk-total-mayor"><span>TOTAL A PAGAR</span><strong>' + dinero(pedidoActual.total) + '</strong></div>'
                + '</div>'
                + '<div class="tk-sep"></div>'
                + '<div class="tk-pie"><p>Pre-cuenta informativa · Pasa a caja para pagar</p></div>';
    }

    const lineas = items.map(d => {
        const cant = textoCantidad(d.cantidad, d.unidadVenta);
        const extras = extrasTextoDetalle(d);
        const extrasHtml = extras.length ? '<small class="receipt-extras">+ ' + escapar(extras.join(', ')) + '</small>' : '';
        return '<div class="receipt-line"><span>' + escapar(cant) + ' x ' + escapar(d.producto)
                + (d.cortesia ? ' (cortesía)' : '') + extrasHtml + '</span><span>' + dinero(d.importe) + '</span></div>';
    }).join('');
    const envio = Number(pedidoActual.costoEnvio || 0) > 0
            ? '<div class="receipt-line"><span>Envío</span><span>' + dinero(pedidoActual.costoEnvio) + '</span></div>' : '';
    const descuento = Number(pedidoActual.descuento || 0) > 0
            ? '<div class="receipt-line"><span>Descuento</span><span>-' + dinero(pedidoActual.descuento) + '</span></div>' : '';

    const botonCobrarAhora = esCajero
            ? '<a class="btn primary full" href="cobro.jsp?pedido=' + pedidoActual.idPedido + '">COBRAR AHORA</a>' : '';
    const claseImprimir = esCajero ? 'btn secondary full' : 'btn primary full';

    abrirModal(
            '<div class="modal-basic"><h2>Pre-cuenta · ' + escapar(pedidoActual.destino) + '</h2>'
            + '<p class="muted">Folio ' + escapar(pedidoActual.folio) + ' · ' + escapar(fechaHora) + '</p>' + lineas + envio + descuento
            + '<div class="receipt-line receipt-total"><strong>TOTAL A PAGAR</strong><strong>' + dinero(pedidoActual.total) + '</strong></div>'
            + '<p class="muted">Pre-cuenta informativa · Pasa a caja para pagar</p>'
            + botonCobrarAhora
            + '<button class="' + claseImprimir + '" onclick="window.print()">IMPRIMIR PRE-CUENTA</button>'
            + '<a class="btn secondary full" href="mesas.jsp">VOLVER A MESAS</a></div>');
}

// Ventana para cancelar el pedido completo
function abrirCancelar() {
    // El mesero necesita el PIN de un cajero o administrador
    abrirModal(
            '<div class="modal-basic"><h2>Cancelar pedido completo</h2>'
            + '<p>Todo lo pendiente saldrá de la pantalla de parrilla y la mesa quedará libre. El folio se conserva como cancelado en reportes.</p>'
            + '<div class="field"><label>Motivo de cancelación</label><input id="motivo" type="hidden" value="">'
            + '<div class="custom-options">' + MOTIVOS_CANCELACION.map(m =>
                '<button type="button" class="custom-option" data-motivo="' + escapar(m) + '" onclick="elegirMotivo(this.dataset.motivo)">' + escapar(m) + '</button>').join('')
            + '</div></div>'
            + '<div class="field" id="campoOtro" hidden><label for="motivoOtro">Escribe el motivo</label><input id="motivoOtro" maxlength="100"></div>'
            + campoPin()
            + '<button class="btn danger full" id="btnConfirmCancelarPedido" onclick="confirmarCancelacion(this)">CONFIRMAR CANCELACIÓN</button>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
}

// Motivos que más se usan; "Otro" pide escribirlo
const MOTIVOS_CANCELACION = ['El cliente se retiró', 'Error en la captura', 'Producto agotado', 'Otro'];

// Marca el motivo elegido (verde con palomita) y muestra el campo si es "Otro"
function elegirMotivo(motivo) {
    document.getElementById('motivo').value = motivo;
    document.querySelectorAll('[data-motivo]').forEach(b => b.classList.toggle('active', b.dataset.motivo === motivo));
    document.getElementById('campoOtro').hidden = motivo !== 'Otro';
    marcarCampo('motivo', '');
}

// Revisa el motivo y el PIN antes de mandar la cancelación
function confirmarCancelacion(btn) {
    const elegido = document.getElementById('motivo').value;
    if (!elegido) {
        marcarCampo('motivo', 'Elige un motivo');
        return;
    }
    const otro = document.getElementById('motivoOtro').value.trim();
    // "Otro" a secas no le dice nada a nadie; se pide que expliquen
    if (elegido === 'Otro' && !otro) {
        marcarCampo('motivoOtro', 'Campo obligatorio');
        return;
    }
    if (!esCajero && !leerPin()) {
        marcarCampo('pinAutoriza', 'Campo obligatorio');
        return;
    }
    cancelarPedido(elegido + (otro ? ': ' + otro : ''), btn);
}

/**
 * POST /api/pedidos/{id}/cancelar con el motivo y, si hace falta, el PIN.
 */
async function cancelarPedido(motivo, btn) {
    if (mutandoDetalle) return;
    mutandoDetalle = true;
    const boton = btn || document.getElementById('btnConfirmCancelarPedido');
    if (boton) {
        boton.disabled = true;
        boton.textContent = 'CANCELANDO...';
    }
    try {
        await api('api/pedidos/' + pedidoActual.idPedido + '/cancelar', 'POST', {
            motivo: motivo,
            pin: leerPin()
        });
    } catch (e) {
        mostrarAviso(e.message, true);
        if (boton) {
            boton.disabled = false;
            boton.textContent = 'CANCELAR PEDIDO';
        }
        mutandoDetalle = false;
        return;
    }
    mutandoDetalle = false;
    cerrarModal();
    detalles = [];
    mostrarAviso('Pedido cancelado');
    setTimeout(() => window.location.href = 'mesas.jsp', 1200);
}

// ---------- Salir sin enviar ----------

/**
 * Si hay productos nuevos sin mandar y el mesero se quiere ir, primero se le
 * pregunta. Si dice que sí, se descartan; como un pedido nuevo no existe en la
 * base hasta que se envía, la mesa se queda libre sola.
 */
function intentarSalir(destino) {
    if (detalles.length === 0) {
        window.location.href = destino;
        return;
    }
    abrirModal('<div class="modal-basic"><h2>Productos sin enviar</h2>'
            + '<p>¿Quieres salir sin enviar los productos a cocina?</p>'
            + '<button class="btn danger full" data-destino="' + escapar(destino) + '" onclick="salirDescartando(this.dataset.destino)">SÍ, SALIR SIN ENVIAR</button>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR AL PEDIDO</button></div>');
}

// El mesero acepto salir: se olvida lo nuevo y se va (o cierra sesión)
function salirDescartando(destino) {
    detalles = [];
    if (destino === '__LOGOUT__') {
        cerrarSesion();
        return;
    }
    window.location.href = destino;
}

// Todos los enlaces del encabezado, "Cambiar usuario", "Volver a mesas" y enlaces dinámicos pasan por la pregunta
function protegerEnlaces() {
    document.querySelectorAll('.header-nav a, .brand, .title-actions a').forEach(enlace => {
        enlace.addEventListener('click', evento => {
            if (detalles.length > 0) {
                evento.preventDefault();
                intentarSalir(enlace.getAttribute('href'));
            }
        });
    });
    const btnSalir = document.getElementById('btnCerrarSesion');
    if (btnSalir) {
        btnSalir.removeAttribute('onclick');
        btnSalir.addEventListener('click', () => {
            if (detalles.length > 0) {
                intentarSalir('__LOGOUT__');
            } else {
                cerrarSesion();
            }
        });
    }
    // Enlaces dinámicos dentro del ticket o modales (cuentas separadas, ir a cobrar, etc.)
    const acciones = document.getElementById('accionesTicket');
    if (acciones) {
        acciones.addEventListener('click', evento => {
            const enlace = evento.target.closest('a[href]');
            if (enlace && detalles.length > 0) {
                evento.preventDefault();
                intentarSalir(enlace.getAttribute('href'));
            }
        });
    }
    const modalRoot = document.getElementById('modal-root');
    if (modalRoot) {
        modalRoot.addEventListener('click', evento => {
            const enlace = evento.target.closest('a[href]');
            if (enlace && detalles.length > 0) {
                evento.preventDefault();
                intentarSalir(enlace.getAttribute('href'));
            }
        });
    }
    // Si cierran la pestana o recargan, el navegador hace su propia pregunta
    window.addEventListener('beforeunload', evento => {
        if (detalles.length > 0) {
            evento.preventDefault();
            evento.returnValue = '';
        }
    });
}

// ---------- Ventana "Abrir pedido" (subflujo Tipar pedido) ----------

// Personas que se eligen con los botones - y + (de 1 a 20)
let personasElegidas = 2;

/**
 * Ventana del inicio del pedido. En mesa: "Comer aquí" y el número de personas
 * con botones grandes (nada de teclado). Para llevar: nombre del cliente y por
 * dónde llegó (las apps usan su precio). Si ya se estaban editando datos o hay
 * productos capturados, deja cerrar sin perder el pedido.
 */
function abrirVentanaPedido(editando = false) {
    editandoDatosPedido = Boolean(editando);
    const puedeCerrarSinPerder = editandoDatosPedido || datosPedidoCapturados || detalles.length > 0;
    const textoPrincipal = puedeCerrarSinPerder ? 'GUARDAR DATOS' : 'ABRIR PEDIDO';
    const botonSecundario = puedeCerrarSinPerder
            ? '<button type="button" class="btn secondary full" onclick="cerrarModal()">CERRAR</button>'
            : '<a class="btn secondary full" href="mesas.jsp">REGRESAR A MESAS</a>';

    if (tipo === 'LOCAL') {
        abrirModal('<div class="modal-basic"><h2>' + (puedeCerrarSinPerder ? 'Cambiar datos' : 'Abrir pedido') + ' · ' + escapar(textoDestino()) + '</h2>'
                + '<div class="custom-options"><span class="custom-option active">Comer aquí</span></div>'
                + '<div class="quantity-panel"><div><strong>PERSONAS</strong><small>Cuántos se sientan</small></div>'
                + '<div class="large-qty">'
                + '<button type="button" onclick="cambiarPersonas(-1)" ' + (personasElegidas <= 1 ? 'disabled' : '') + ' aria-label="Una persona menos">-</button>'
                + '<span>' + personasElegidas + '<small>' + (personasElegidas === 1 ? 'PERSONA' : 'PERSONAS') + '</small></span>'
                + '<button type="button" onclick="cambiarPersonas(1)" ' + (personasElegidas >= 20 ? 'disabled' : '') + ' aria-label="Una persona más">+</button>'
                + '</div></div>'
                + '<button class="btn primary full" onclick="confirmarAbrirPedido()">' + textoPrincipal + '</button>'
                + botonSecundario + '</div>');
        return;
    }
    const nombre = document.getElementById('nombreCliente').value;
    abrirModal('<div class="modal-basic"><h2>' + (puedeCerrarSinPerder ? 'Cambiar datos · Para llevar' : 'Pedido para llevar') + '</h2>'
            + '<div class="field"><label for="nombreVentana">Nombre del cliente (para llamarlo cuando esté listo)</label>'
            + '<div class="nombre-rapido-row">'
            + '<input id="nombreVentana" maxlength="100" value="' + escapar(nombre) + '" placeholder="Ej. Ana, Juan...">'
            + '<button type="button" class="btn secondary compact" onclick="elegirMostradorRapido()">Mostrador</button>'
            + '</div></div>'
            + '<div class="field"><label>Por dónde llegó</label><div class="custom-options" id="canales"></div></div>'
            + '<button class="btn primary full" onclick="confirmarAbrirPedido()">' + textoPrincipal + '</button>'
            + botonSecundario + '</div>');
    dibujarCanales();
}

// 1 toque en "Mostrador": llena el nombre y entra al menú de inmediato
function elegirMostradorRapido() {
    const campo = document.getElementById('nombreVentana');
    if (campo) {
        campo.value = 'Mostrador';
    }
    confirmarAbrirPedido();
}

// Botones - y + de personas; se vuelve a pintar la ventana
function cambiarPersonas(cambio) {
    personasElegidas = Math.max(1, Math.min(20, personasElegidas + cambio));
    abrirVentanaPedido(editandoDatosPedido);
}

// Guarda lo de la ventana y deja al mesero en el menú
function confirmarAbrirPedido() {
    if (tipo === 'LOCAL') {
        document.getElementById('numeroPersonas').value = personasElegidas;
    } else {
        const nombre = document.getElementById('nombreVentana').value.trim();
        if (!nombre) {
            marcarCampo('nombreVentana', 'Campo obligatorio');
            return;
        }
        document.getElementById('nombreCliente').value = nombre;
    }
    datosPedidoCapturados = true;
    editandoDatosPedido = false;
    cerrarModal();
    dibujarTicket();
}

// ---------- Opciones de la mesa o del pedido ----------

/**
 * Ventana con las acciones que se usan poco. Las comunes van arriba y
 * "Cancelar pedido" va al final, separado y en rojo, para no picarlo sin querer.
 */
function abrirOpciones() {
    let html = '<div class="modal-basic"><h2>Más opciones · ' + escapar(textoDestino()) + '</h2>';
    if (tipo === 'LOCAL') {
        html += '<button class="btn secondary full" onclick="abrirCambiarMesa()">CAMBIAR DE MESA</button>'
                + '<button class="btn secondary full" onclick="abrirJuntarMesa()">JUNTAR CON OTRA MESA</button>';
        if (pedidoActual.estado === 'ABIERTO') {
            html += '<a class="btn secondary full" href="tomarPedido.jsp?mesa=' + idMesa + '&separada=1">NUEVA CUENTA SEPARADA</a>';
        }
    }
    html += '<div class="separador-peligro"></div>'
            + '<button class="btn outline full opcion-peligrosa" onclick="abrirCancelar()">CANCELAR PEDIDO COMPLETO</button>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>';
    abrirModal(html);
}

// ---------- Cambiar de mesa y juntar mesas ----------

// Paso para los botones - y + de un producto ya enviado: 1 pieza o 1/4 de kilo
function pasoDe(unidad) {
    return unidad === 'KILO' ? PASO_KILO : 1;
}

/**
 * Ventana para pasar la cuenta a otra mesa (RN-12). Solo se pueden tocar las
 * mesas libres; las demas salen apagadas para que no haya error de dedo.
 */
async function abrirCambiarMesa() {
    await abrirSelectorMesas('CAMBIAR DE MESA', 'Toca la mesa libre a donde se pasa la cuenta.', 'cambiarMesa');
}

// Ventana para juntar una mesa libre con esta mesa (RN-13)
async function abrirJuntarMesa() {
    await abrirSelectorMesas('JUNTAR CON OTRA MESA', 'Toca la mesa libre que se junta con la mesa ' + pedidoActual.numeroMesa + '.', 'juntarMesa');
}

// Dibuja las mesas en la ventana; accion es el nombre de la funcion que se llama al tocar
async function abrirSelectorMesas(titulo, instruccion, accion) {
    let mesas;
    try {
        mesas = await api('api/mesas');
    } catch (e) {
        mostrarAviso(e.message, true);
        return;
    }
    const botones = mesas.map(m => {
        const libre = m.estado === 'DISPONIBLE' && !m.juntoAMesa && m.idMesa !== idMesa;
        return '<button class="table-tile ' + (libre ? '' : 'occupied') + '" ' + (libre ? '' : 'disabled')
                + ' onclick="' + accion + '(' + m.idMesa + ', ' + m.numero + ', this)">'
                // Número de mesa grande y su estado; las que no se pueden elegir salen apagadas
                + '<strong>Mesa ' + m.numero + '</strong>'
                + '<span class="table-state">' + (libre ? 'Libre' : (m.juntoAMesa ? 'Junto a mesa ' + m.juntoAMesa : 'No disponible')) + '</span></button>';
    }).join('');
    abrirModal('<div class="modal-basic"><h2>' + titulo + '</h2><p>' + instruccion + '</p>'
            + '<div class="table-grid selector-mesas">' + botones + '</div>'
            + '<button class="btn secondary full" onclick="cerrarModal()">REGRESAR</button></div>');
}

// Pasa la cuenta a la mesa elegida y abre la cuenta ya en su mesa nueva
async function cambiarMesa(idDestino, numero, btn) {
    if (mutandoDetalle) return;
    mutandoDetalle = true;
    if (btn) btn.disabled = true;
    try {
        pedidoActual = await api('api/pedidos/' + pedidoActual.idPedido + '/mesa', 'POST', {idMesa: idDestino});
        ultimaFirmaPedido = JSON.stringify(pedidoActual);
        idMesa = pedidoActual.idMesa;
        history.replaceState(null, '', 'tomarPedido.jsp?pedido=' + pedidoActual.idPedido);
        cerrarModal();
        await cargarCuentasMesa();
        dibujarTicket();
        mostrarAviso('La cuenta se pasó a la mesa ' + numero);
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) btn.disabled = false;
    } finally {
        mutandoDetalle = false;
    }
}

// Junta la mesa elegida con la mesa de esta cuenta (esta queda como principal)
async function juntarMesa(idOtra, numero, btn) {
    if (mutandoDetalle) return;
    mutandoDetalle = true;
    if (btn) btn.disabled = true;
    try {
        await api('api/mesas/' + idOtra + '/juntar', 'POST', {idPrincipal: idMesa});
        cerrarModal();
        mostrarAviso('La mesa ' + numero + ' quedó junto a la mesa ' + pedidoActual.numeroMesa);
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) btn.disabled = false;
    } finally {
        mutandoDetalle = false;
    }
}

// ---------- Inicio ----------

// Arranque de la pantalla: menu, pedido y el refresco cada pocos segundos
async function iniciar() {
    protegerEnlaces();
    try {
        await cargarMenu();
        await cargarPedido();
        if (!pedidoActual && tipo === 'LOCAL') {
            // Mesa libre: entrar directo al menú con default 2 personas (sin modal bloqueante)
            personasElegidas = 2;
            document.getElementById('numeroPersonas').value = 2;
            datosPedidoCapturados = true;
        }
        dibujarTicket();
        // Solo para llevar nuevo pide nombre/canal al entrar
        if (!pedidoActual && tipo === 'LLEVAR') {
            abrirVentanaPedido();
        }
    } catch (e) {
        mostrarAviso(e.message, true);
    }
    setInterval(refrescarPedido, INTERVALO_REFRESCO);
}

iniciar();
