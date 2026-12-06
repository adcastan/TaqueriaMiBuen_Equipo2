/*
 * menu.js - Script de menu.jsp (Administrar Menú).
 * Permite crear, modificar, marcar disponible/agotado y dar de baja productos,
 * además de registrar categorías e ingredientes extra.
 * Taquería Mi Buen · Punto de Venta
 */

let categoriasMenu = [];   // categorías con sus productos (GET /api/menu)
let catalogoExtras = [];   // todos los extras (GET /api/menu/extras)
let categoriaActiva = 0;   // 0 = todas
let soloAgotados = false;  // alternado al tocar la pill roja "X agotados"

// Estado temporal del formulario de producto en el modal
let extrasElegidos = new Set();
let piezasPaquete = [];    // [{idProducto, nombre, cantidad}]
let parrillaEditadaManual = false;

async function cargarTodo() {
    try {
        const [menu, extras] = await Promise.all([
            api('api/menu'),
            api('api/menu/extras')
        ]);
        categoriasMenu = menu;
        catalogoExtras = extras;
        dibujarFiltros();
        dibujarProductos();
    } catch (e) {
        document.getElementById('listaProductos').innerHTML =
                '<div class="card empty"><strong>No se pudo cargar el menú</strong>'
                + '<p>' + escapar(e.message) + '</p>'
                + '<button class="btn primary" type="button" onclick="cargarTodo()">REINTENTAR</button></div>';
    }
}

function todosLosProductos() {
    const lista = [];
    for (const c of categoriasMenu) {
        for (const p of c.productos) {
            lista.push(p);
        }
    }
    return lista;
}

function buscarProductoLocal(idProducto) {
    return todosLosProductos().find(p => p.idProducto === idProducto) || null;
}

function dibujarFiltros() {
    const cont = document.getElementById('chipsCategorias');
    let html = '<button class="chip' + (categoriaActiva === 0 ? ' on' : '') + '" type="button" onclick="elegirCategoria(0)">Todas</button>';
    for (const c of categoriasMenu) {
        const on = categoriaActiva === c.idCategoria ? ' on' : '';
        html += '<button class="chip' + on + '" type="button" onclick="elegirCategoria(' + c.idCategoria + ')">'
                + escapar(c.nombre) + ' (' + c.productos.length + ')</button>';
    }
    cont.innerHTML = html;

    const todos = todosLosProductos();
    const disponibles = todos.filter(p => p.disponible).length;
    const agotados = todos.length - disponibles;
    if (agotados === 0) {
        soloAgotados = false;
    }
    const pillAgotados = agotados > 0
            ? '<button type="button" class="pill red pill-clickable' + (soloAgotados ? ' active' : '') + '" onclick="alternarSoloAgotados()" title="Toca para ver solo los productos agotados">'
              + (soloAgotados ? '✓ Solo agotados (' + agotados + ')' : agotados + (agotados === 1 ? ' agotado · Ver' : ' agotados · Ver'))
              + '</button>'
            : '';
    const pillExtras = catalogoExtras.length > 0
            ? '<span class="pill">' + catalogoExtras.length + (catalogoExtras.length === 1 ? ' extra' : ' extras') + '</span>'
            : '';
    document.getElementById('resumenMenu').innerHTML =
            '<span class="pill">' + todos.length + (todos.length === 1 ? ' producto activo' : ' productos activos') + '</span>'
            + '<span class="pill green">' + disponibles + (disponibles === 1 ? ' disponible' : ' disponibles') + '</span>'
            + pillAgotados
            + pillExtras;
}

function alternarSoloAgotados() {
    soloAgotados = !soloAgotados;
    dibujarFiltros();
    dibujarProductos();
}

function elegirCategoria(idCategoria) {
    categoriaActiva = idCategoria;
    dibujarFiltros();
    dibujarProductos();
}

function dibujarProductos() {
    const filtro = (document.getElementById('busquedaMenu').value || '').trim().toLowerCase();
    const productos = todosLosProductos().filter(p => {
        if (soloAgotados && p.disponible) return false;
        if (categoriaActiva !== 0 && p.idCategoria !== categoriaActiva) return false;
        if (filtro && !p.nombre.toLowerCase().includes(filtro)
                && !(p.descripcion || '').toLowerCase().includes(filtro)) {
            return false;
        }
        return true;
    });

    const cont = document.getElementById('listaProductos');
    if (productos.length === 0) {
        cont.innerHTML = '<div class="card empty"><strong>No hay productos para mostrar</strong>'
                + 'Prueba con otra categoría o toca «+ AGREGAR PRODUCTO».</div>';
        return;
    }

    cont.innerHTML = productos.map(p => {
        const badgeEstado = p.disponible
                ? '<span class="pill green">Disponible</span>'
                : '<span class="pill red">Agotado</span>';
        const unidad = p.unidadVenta === 'KILO' ? 'Por kilo' : 'Por pieza';
        const estacion = p.pasaPorParrilla ? 'Parrilla / Cocina' : 'Entrega directa';
        const appsHtml = p.precioAppsCapturado != null
                ? '<span class="pill amber">Apps ' + dinero(p.precioAppsCapturado) + '</span>'
                : '';
        const extrasTexto = p.extras && p.extras.length
                ? '<p class="meta-menu"><strong>Extras:</strong> ' + p.extras.map(e => escapar(e.nombre)).join(', ') + '</p>'
                : '';
        const piezasTexto = p.piezas && p.piezas.length
                ? '<p class="meta-menu"><strong>Incluye:</strong> ' + p.piezas.map(escapar).join(', ') + '</p>'
                : '';
        const agotadoPorPieza = !p.disponible && p.disponiblePropia;
        const avisoPiezaAgotada = agotadoPorPieza
                ? '<p class="aviso-paquete-agotado">Agotado por falta de una pieza del paquete</p>'
                : '';
        let btnDisp = '';
        if (!agotadoPorPieza) {
            btnDisp = p.disponiblePropia
                    ? '<button class="btn secondary compact" type="button" onclick="cambiarDisponible(' + p.idProducto + ', false, this)">Marcar agotado</button>'
                    : '<button class="btn primary compact" type="button" onclick="cambiarDisponible(' + p.idProducto + ', true, this)">Marcar disponible</button>';
        }

        return '<article class="card tarjeta-producto-admin' + (p.disponible ? '' : ' agotado') + '">'
                + '<div class="producto-admin-cabeza">'
                + '  <div>'
                + '    <span class="eyebrow">' + escapar(p.categoria) + '</span>'
                + '    <h3>' + escapar(p.nombre) + '</h3>'
                + '  </div>'
                + '  <div class="precio-admin">' + dinero(p.precio) + (p.unidadVenta === 'KILO' ? '<small>/kg</small>' : '') + '</div>'
                + '</div>'
                + (p.descripcion ? '<p class="desc-admin">' + escapar(p.descripcion) + '</p>' : '')
                + '<div class="badges-admin">'
                +    badgeEstado
                + '  <span class="pill">' + unidad + '</span>'
                + '  <span class="pill">' + estacion + '</span>'
                +    appsHtml
                + '</div>'
                + avisoPiezaAgotada
                + piezasTexto
                + extrasTexto
                + '<div class="acciones-admin">'
                + '  <button class="btn secondary compact" type="button" onclick="abrirModalProducto(' + p.idProducto + ')">Modificar</button>'
                +    btnDisp
                + '  <button class="btn outline compact" type="button" onclick="confirmarEliminar(' + p.idProducto + ')">Eliminar</button>'
                + '</div>'
                + '</article>';
    }).join('');
}

// ---------- Modal Agregar / Modificar Producto ----------

function abrirModalProducto(idProducto) {
    if (categoriasMenu.length === 0) {
        mostrarAviso('Primero crea al menos una categoría', true);
        abrirModalCategoria();
        return;
    }
    const p = idProducto ? buscarProductoLocal(idProducto) : null;
    extrasElegidos = new Set(p ? p.extras.map(e => e.idExtra) : []);
    piezasPaquete = p && p.componentes
            ? p.componentes.map(c => ({idProducto: c.idProducto, nombre: c.nombre, cantidad: c.cantidad}))
            : [];
    parrillaEditadaManual = Boolean(p);
    const esPaqueteInicial = piezasPaquete.length > 0;
    const esNuevo = !p;

    const opcionesCat = categoriasMenu.map(c =>
            '<option value="' + c.idCategoria + '"' + (p && p.idCategoria === c.idCategoria ? ' selected' : '') + '>'
            + escapar(c.nombre) + '</option>').join('');

    // Productos simples que pueden formar parte de un paquete (se excluye el propio producto y otros paquetes)
    const candidatosPieza = todosLosProductos().filter(x => (!p || x.idProducto !== p.idProducto) && !x.esPaquete);
    const opcionesPieza = candidatosPieza.map(x =>
            '<option value="' + x.idProducto + '">' + escapar(x.nombre) + ' (' + dinero(x.precio) + ')</option>').join('');

    const titulo = p ? 'Modificar producto' : 'Agregar producto';
    const textoGuardar = p ? 'GUARDAR CAMBIOS' : 'CREAR PRODUCTO';
    const idParam = p ? p.idProducto : 'null';

    abrirModal(
            '<form onsubmit="guardarProducto(' + idParam + '); return false;" novalidate>'
            + '<div class="modal-header"><div><h2>' + titulo + '</h2>'
            + '<p>Los campos con * son obligatorios. Los cambios se ven al instante en las mesas.</p></div></div>'
            + '<div class="modal-body">'
            + '  <div class="form-grid">'
            + '    <div class="field wide" id="campoNombre">'
            + '      <label for="prodNombre">Nombre del producto *</label>'
            + '      <input id="prodNombre" type="text" maxlength="100" value="' + escapar(p ? p.nombre : '') + '" placeholder="Ej. Taco de asada (maíz)">'
            + '      <small class="form-error" id="errNombre"></small>'
            + '    </div>'
            + '    <div class="field">'
            + '      <label for="prodCategoria">Categoría *</label>'
            + '      <select id="prodCategoria" onchange="alCambiarCategoriaModal(' + esNuevo + ')">' + opcionesCat + '</select>'
            + '    </div>'
            + '    <div class="field">'
            + '      <label for="prodUnidad">Se vende por *</label>'
            + '      <select id="prodUnidad">'
            + '        <option value="PIEZA"' + (!p || p.unidadVenta === 'PIEZA' ? ' selected' : '') + '>Pieza (1, 2, 3...)</option>'
            + '        <option value="KILO"' + (p && p.unidadVenta === 'KILO' ? ' selected' : '') + '>Kilo (1/4, 1/2, 1 kg...)</option>'
            + '      </select>'
            + '    </div>'
            + '    <div class="field" id="campoPrecio">'
            + '      <label for="prodPrecio">Precio normal ($) *</label>'
            + '      <input id="prodPrecio" type="number" step="0.50" min="0.01" value="' + (p ? Number(p.precio) : '') + '" placeholder="Ej. 45.00" onfocus="this.select()" oninput="verificarPrecioApps()">'
            + '      <small class="form-error" id="errPrecio"></small>'
            + '    </div>'
            + '    <div class="field" id="campoPrecioApps">'
            + '      <label for="prodPrecioApps">Precio apps DiDi / Uber ($)</label>'
            + '      <input id="prodPrecioApps" type="number" step="0.50" min="0.01" value="' + (p && p.precioAppsCapturado != null ? Number(p.precioAppsCapturado) : '') + '" placeholder="Opcional (si se deja vacío usa el normal)" onfocus="this.select()" oninput="verificarPrecioApps()">'
            + '      <small class="form-error" id="errPrecioApps"></small>'
            + '    </div>'
            + '    <div class="field wide" id="wrapAvisoApps" hidden>'
            + '      <div class="warning-bar">El precio de apps es menor al precio normal. Verifica si es correcto.</div>'
            + '    </div>'
            + '    <div class="field wide">'
            + '      <label for="prodDescripcion">Descripción</label>'
            + '      <textarea id="prodDescripcion" maxlength="255" placeholder="Ej. Tortilla de maíz recién hecha, carne asada al carbón">' + escapar(p ? (p.descripcion || '') : '') + '</textarea>'
            + '    </div>'
            + '  </div>'
            + '  <div class="checks-admin">'
            + '    <label class="check-comparar"><input id="prodParrilla" type="checkbox"' + (!p || p.pasaPorParrilla ? ' checked' : '') + ' onchange="parrillaEditadaManual = true"> Pasa por parrilla (sale en el monitor de cocina)</label>'
            + '    <label class="check-comparar"><input id="prodDisponible" type="checkbox"' + (!p || p.disponiblePropia ? ' checked' : '') + '> Disponible para vender hoy</label>'
            + '  </div>'
            + (catalogoExtras.length > 0 ? (
                '  <div class="bloque-modal-admin">'
                + '    <label class="label-bloque">Ingredientes extra permitidos</label>'
                + '    <div class="chips-extras" id="contenedorExtrasModal"></div>'
                + '  </div>'
            ) : '')
            + (candidatosPieza.length ? (
                '  <div class="bloque-modal-admin">'
                + '    <label class="check-comparar"><input id="prodEsPaquete" type="checkbox"' + (esPaqueteInicial ? ' checked' : '') + ' onchange="alternarBloquePaquete()"> Este producto es un paquete / combo</label>'
                + '    <div id="contenidoPaquete"' + (esPaqueteInicial ? '' : ' hidden') + '>'
                + '      <small class="ayuda-bloque">Si agregas piezas, la parrilla verá cuántas piezas preparar y el paquete se agotará solo si falta una pieza.</small>'
                + '      <div class="agregar-pieza-row">'
                + '        <select id="selectPieza">' + opcionesPieza + '</select>'
                + '        <input id="cantidadPieza" type="number" min="1" max="50" value="1" aria-label="Cantidad">'
                + '        <button class="btn secondary compact" type="button" onclick="agregarPiezaPaquete()">Agregar pieza</button>'
                + '      </div>'
                + '      <div class="lista-piezas-modal" id="listaPiezasModal"></div>'
                + '    </div>'
                + '  </div>'
            ) : '')
            + '</div>'
            + '<div class="modal-footer">'
            + '  <button class="btn secondary" type="button" onclick="cerrarModal()">Cancelar</button>'
            + '  <button class="btn primary" type="submit" id="btnGuardarProd">' + textoGuardar + '</button>'
            + '</div></form>');

    dibujarExtrasModal();
    dibujarPiezasModal();
    verificarPrecioApps();
    if (esNuevo) {
        alCambiarCategoriaModal(true);
    }
    const campoNombre = document.getElementById('prodNombre');
    if (campoNombre) campoNombre.focus();
}

function esCategoriaBebida(idCategoria) {
    const cat = categoriasMenu.find(c => c.idCategoria === Number(idCategoria));
    if (!cat || !cat.nombre) return false;
    const n = cat.nombre.toLowerCase();
    return n.includes('bebida') || n.includes('refresco') || n.includes('agua');
}

function alCambiarCategoriaModal(esNuevo) {
    if (!esNuevo || parrillaEditadaManual) return;
    const sel = document.getElementById('prodCategoria');
    const check = document.getElementById('prodParrilla');
    if (!sel || !check) return;
    check.checked = !esCategoriaBebida(sel.value);
}

function verificarPrecioApps() {
    const wrap = document.getElementById('wrapAvisoApps');
    if (!wrap) return;
    const precio = Number(document.getElementById('prodPrecio').value);
    const appsTxt = document.getElementById('prodPrecioApps').value.trim();
    const apps = Number(appsTxt);
    wrap.hidden = !(appsTxt !== '' && precio > 0 && apps > 0 && apps < precio);
}

function alternarBloquePaquete() {
    const check = document.getElementById('prodEsPaquete');
    const bloque = document.getElementById('contenidoPaquete');
    if (bloque && check) {
        bloque.hidden = !check.checked;
    }
}

function dibujarExtrasModal() {
    const cont = document.getElementById('contenedorExtrasModal');
    if (!cont) return;
    if (catalogoExtras.length === 0) {
        cont.innerHTML = '<small class="ayuda-bloque">Aún no hay extras registrados.</small>';
        return;
    }
    cont.innerHTML = catalogoExtras.map(e => {
        const on = extrasElegidos.has(e.idExtra);
        const etiquetaPrecio = Number(e.precio) > 0 ? ' (+' + dinero(e.precio) + ')' : ' (Sin costo)';
        return '<button class="chip' + (on ? ' on' : '') + '" type="button" onclick="alternarExtra(' + e.idExtra + ')">'
                + (on ? '✓ ' : '') + escapar(e.nombre) + etiquetaPrecio + '</button>';
    }).join('');
}

function alternarExtra(idExtra) {
    if (extrasElegidos.has(idExtra)) {
        extrasElegidos.delete(idExtra);
    } else {
        extrasElegidos.add(idExtra);
    }
    dibujarExtrasModal();
}

function agregarPiezaPaquete() {
    const sel = document.getElementById('selectPieza');
    const cantInput = document.getElementById('cantidadPieza');
    const idComp = Number(sel.value);
    const cantidad = parseInt(cantInput.value, 10);
    if (!idComp || !cantidad || cantidad < 1) {
        mostrarAviso('Indica una cantidad mayor a cero para la pieza', true);
        return;
    }
    const prod = buscarProductoLocal(idComp);
    const existente = piezasPaquete.find(x => x.idProducto === idComp);
    if (existente) {
        existente.cantidad += cantidad;
    } else {
        piezasPaquete.push({idProducto: idComp, nombre: prod ? prod.nombre : ('Producto #' + idComp), cantidad: cantidad});
    }
    cantInput.value = '1';
    dibujarPiezasModal();
}

function quitarPiezaPaquete(idComp) {
    piezasPaquete = piezasPaquete.filter(x => x.idProducto !== idComp);
    dibujarPiezasModal();
}

function dibujarPiezasModal() {
    const cont = document.getElementById('listaPiezasModal');
    if (!cont) return;
    if (piezasPaquete.length === 0) {
        cont.innerHTML = '';
        return;
    }
    let sumaSueltas = 0;
    const filas = piezasPaquete.map(x => {
        const prod = buscarProductoLocal(x.idProducto);
        const subtotal = prod ? Number(prod.precio || 0) * Number(x.cantidad || 0) : 0;
        sumaSueltas += subtotal;
        return '<div class="renglon-pieza-modal">'
                + '<span><strong>' + x.cantidad + ' x</strong> ' + escapar(x.nombre)
                + (prod ? ' <small class="muted">(' + dinero(subtotal) + ')</small>' : '') + '</span>'
                + '<button class="btn outline compact" type="button" onclick="quitarPiezaPaquete(' + x.idProducto + ')">Quitar</button>'
                + '</div>';
    }).join('');
    cont.innerHTML = filas
            + '<div class="suma-piezas-sueltas">Suma de piezas sueltas: <strong>' + dinero(sumaSueltas) + '</strong></div>';
}

async function guardarProducto(idProducto) {
    const nombre = document.getElementById('prodNombre').value.trim();
    const idCategoria = Number(document.getElementById('prodCategoria').value);
    const unidadVenta = document.getElementById('prodUnidad').value;
    const precioTxt = document.getElementById('prodPrecio').value.trim();
    const precioAppsTxt = document.getElementById('prodPrecioApps').value.trim();
    const descripcion = document.getElementById('prodDescripcion').value.trim();
    const pasaPorParrilla = document.getElementById('prodParrilla').checked;
    const disponible = document.getElementById('prodDisponible').checked;

    // Limpiar errores previos
    ['campoNombre', 'campoPrecio', 'campoPrecioApps'].forEach(id => document.getElementById(id).classList.remove('invalid'));
    ['errNombre', 'errPrecio', 'errPrecioApps'].forEach(id => document.getElementById(id).textContent = '');

    let valido = true;
    if (!nombre) {
        document.getElementById('campoNombre').classList.add('invalid');
        document.getElementById('errNombre').textContent = 'Campo obligatorio';
        valido = false;
    }
    const precio = Number(precioTxt);
    if (!precioTxt || isNaN(precio) || precio <= 0) {
        document.getElementById('campoPrecio').classList.add('invalid');
        document.getElementById('errPrecio').textContent = 'Escribe un precio mayor a cero';
        valido = false;
    }
    let precioApps = null;
    if (precioAppsTxt !== '') {
        precioApps = Number(precioAppsTxt);
        if (isNaN(precioApps) || precioApps <= 0) {
            document.getElementById('campoPrecioApps').classList.add('invalid');
            document.getElementById('errPrecioApps').textContent = 'Debe ser mayor a cero o quedar vacío';
            valido = false;
        }
    }
    if (!valido) return;

    const esPaqueteActivo = document.getElementById('prodEsPaquete')
            ? document.getElementById('prodEsPaquete').checked
            : false;
    const componentes = {};
    if (esPaqueteActivo) {
        for (const p of piezasPaquete) {
            componentes[p.idProducto] = p.cantidad;
        }
    }

    const payload = {
        idCategoria: idCategoria,
        nombre: nombre,
        descripcion: descripcion,
        precio: precio,
        precioApps: precioApps,
        unidadVenta: unidadVenta,
        pasaPorParrilla: pasaPorParrilla,
        disponible: disponible,
        idsExtras: Array.from(extrasElegidos),
        componentes: componentes
    };

    const btn = document.getElementById('btnGuardarProd');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
        if (idProducto) {
            await api('api/menu/productos/' + idProducto, 'PUT', payload);
            mostrarAviso('Producto actualizado correctamente');
        } else {
            await api('api/menu/productos', 'POST', payload);
            mostrarAviso('Producto agregado al menú');
        }
        cerrarModal();
        await cargarTodo();
    } catch (e) {
        mostrarAviso(e.message, true);
    } finally {
        btn.disabled = false;
    }
}

// ---------- Disponibilidad y Baja ----------

async function cambiarDisponible(idProducto, disponible, btn) {
    if (btn) {
        if (btn.disabled) return;
        btn.disabled = true;
    }
    try {
        await api('api/menu/productos/' + idProducto + '/disponible', 'POST', {disponible: disponible});
        mostrarAviso(disponible ? 'Producto marcado como disponible' : 'Producto marcado como agotado');
        await cargarTodo();
    } catch (e) {
        mostrarAviso(e.message, true);
        if (btn) btn.disabled = false;
    }
}

function confirmarEliminar(idProducto) {
    const p = buscarProductoLocal(idProducto);
    if (!p) return;
    abrirModal(
            '<div class="modal-header"><div><h2>Eliminar producto del menú</h2>'
            + '<p>Esta acción retira el producto del menú para los meseros. Los pedidos anteriores se conservan intactos.</p></div></div>'
            + '<div class="modal-body">'
            + '  <p class="confirm-texto">¿Seguro que quieres retirar <strong>' + escapar(p.nombre) + '</strong> (' + dinero(p.precio) + ')?</p>'
            + '  <p class="warning-bar"><strong>¿Solo se acabó hoy?</strong> Mejor usa <strong>«Marcar agotado»</strong> en lugar de eliminarlo del menú.</p>'
            + '</div>'
            + '<div class="modal-footer">'
            + '  <button class="btn secondary" type="button" onclick="cerrarModal()">Cancelar</button>'
            + '  <button class="btn danger" type="button" id="btnConfirmEliminar" onclick="eliminarProducto(' + p.idProducto + ')">SÍ, ELIMINAR</button>'
            + '</div>');
}

async function eliminarProducto(idProducto) {
    const btn = document.getElementById('btnConfirmEliminar');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
        await api('api/menu/productos/' + idProducto, 'DELETE');
        cerrarModal();
        mostrarAviso('Producto retirado del menú');
        await cargarTodo();
    } catch (e) {
        mostrarAviso(e.message, true);
        btn.disabled = false;
    }
}

// ---------- Categorías y Extras ----------

function abrirModalCategoria() {
    abrirModal(
            '<form onsubmit="guardarCategoria(); return false;" novalidate>'
            + '<div class="modal-header"><div><h2>Nueva categoría</h2>'
            + '<p>Ejemplo: Tacos, Quesadillas, Bebidas, Paquetes, Postres.</p></div></div>'
            + '<div class="modal-body">'
            + '  <div class="field" id="campoCatNombre">'
            + '    <label for="catNombre">Nombre de la categoría *</label>'
            + '    <input id="catNombre" type="text" maxlength="50" placeholder="Ej. Postres">'
            + '    <small class="form-error" id="errCatNombre"></small>'
            + '  </div>'
            + '  <div class="field">'
            + '    <label for="catOrden">Orden en el menú</label>'
            + '    <input id="catOrden" type="number" min="1" value="' + (categoriasMenu.length + 1) + '">'
            + '  </div>'
            + '</div>'
            + '<div class="modal-footer">'
            + '  <button class="btn secondary" type="button" onclick="cerrarModal()">Cancelar</button>'
            + '  <button class="btn primary" type="submit" id="btnGuardarCat">GUARDAR CATEGORÍA</button>'
            + '</div></form>');
    const campo = document.getElementById('catNombre');
    if (campo) campo.focus();
}

async function guardarCategoria() {
    document.getElementById('campoCatNombre').classList.remove('invalid');
    document.getElementById('errCatNombre').textContent = '';

    const nombre = document.getElementById('catNombre').value.trim();
    const orden = parseInt(document.getElementById('catOrden').value, 10) || (categoriasMenu.length + 1);
    if (!nombre) {
        document.getElementById('campoCatNombre').classList.add('invalid');
        document.getElementById('errCatNombre').textContent = 'Campo obligatorio';
        return;
    }
    const btn = document.getElementById('btnGuardarCat');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
        await api('api/menu/categorias', 'POST', {nombre: nombre, orden: orden});
        cerrarModal();
        mostrarAviso('Categoría agregada');
        await cargarTodo();
    } catch (e) {
        mostrarAviso(e.message, true);
        btn.disabled = false;
    }
}

function abrirModalExtra() {
    abrirModal(
            '<form onsubmit="guardarExtra(); return false;" novalidate>'
            + '<div class="modal-header"><div><h2>Nuevo ingrediente extra</h2>'
            + '<p>Se podrá asignar a los platillos del menú (ejemplo: Queso extra, Aguacate).</p></div></div>'
            + '<div class="modal-body">'
            + '  <div class="field" id="campoExtNombre">'
            + '    <label for="extNombre">Nombre del extra *</label>'
            + '    <input id="extNombre" type="text" maxlength="60" placeholder="Ej. Queso gratinado">'
            + '    <small class="form-error" id="errExtNombre"></small>'
            + '  </div>'
            + '  <div class="field" id="campoExtPrecio">'
            + '    <label for="extPrecio">Precio adicional ($) *</label>'
            + '    <input id="extPrecio" type="number" step="0.50" min="0" value="0" placeholder="0 si no tiene costo" onfocus="this.select()">'
            + '    <small class="form-error" id="errExtPrecio"></small>'
            + '  </div>'
            + '</div>'
            + '<div class="modal-footer">'
            + '  <button class="btn secondary" type="button" onclick="cerrarModal()">Cancelar</button>'
            + '  <button class="btn primary" type="submit" id="btnGuardarExt">GUARDAR EXTRA</button>'
            + '</div></form>');
    const campo = document.getElementById('extNombre');
    if (campo) campo.focus();
}

async function guardarExtra() {
    ['campoExtNombre', 'campoExtPrecio'].forEach(id => document.getElementById(id).classList.remove('invalid'));
    ['errExtNombre', 'errExtPrecio'].forEach(id => document.getElementById(id).textContent = '');

    const nombre = document.getElementById('extNombre').value.trim();
    const precioTxt = document.getElementById('extPrecio').value.trim();
    const precio = Number(precioTxt);
    let ok = true;
    if (!nombre) {
        document.getElementById('campoExtNombre').classList.add('invalid');
        document.getElementById('errExtNombre').textContent = 'Campo obligatorio';
        ok = false;
    }
    if (precioTxt === '' || isNaN(precio) || precio < 0) {
        document.getElementById('campoExtPrecio').classList.add('invalid');
        document.getElementById('errExtPrecio').textContent = 'Escribe 0 o un monto positivo';
        ok = false;
    }
    if (!ok) return;

    const btn = document.getElementById('btnGuardarExt');
    if (btn.disabled) return;
    btn.disabled = true;
    try {
        await api('api/menu/extras', 'POST', {nombre: nombre, precio: precio});
        cerrarModal();
        mostrarAviso('Extra registrado');
        await cargarTodo();
    } catch (e) {
        mostrarAviso(e.message, true);
        btn.disabled = false;
    }
}

cargarTodo();
