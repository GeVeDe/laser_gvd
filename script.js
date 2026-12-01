// Configuración de Supabase
const SUPABASE_URL = 'https://ynorgaqusydmyfqrkxij.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_-kvtZaGkQo_RRrPmDbquyA_0efoKrqp';
const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let productosPublicados = [];
let productoActual = null;
let slideActualCarrusel = 0;

let indiceVarianteDraft = 0;
let cantidadDraft = 1;
let piezasAgregadas = [];

function formatearDecimal(valor) {
    const num = Number(valor) || 0;
    return num.toFixed(2);
}

function formatearEnteroODecimal(valor) {
    const num = Number(valor) || 0;
    return Number.isInteger(num) ? num.toString() : num.toFixed(2);
}

function normalizarVariante(v) {
    const precioOriginal = Number(v.precio_original ?? v.precio ?? 0) || 0;
    const descuentoPct = Number(v.descuento_pct ?? 0) || 0;
    const enPromo = Boolean(v.en_promo) || descuentoPct > 0;
    const precioFinal = enPromo
        ? Number((precioOriginal * (1 - Math.min(Math.max(descuentoPct, 0), 99) / 100)).toFixed(2))
        : Number((v.precio_final ?? v.precio ?? precioOriginal) || 0);
    const stock = Number(v.stock ?? 0) || 0;
    const imagenUrl = v.imagen_url && String(v.imagen_url).trim() !== ""
        ? String(v.imagen_url).trim()
        : null;

    return {
        nombre: v.nombre ? String(v.nombre) : "Estándar",
        precioOriginal,
        precioFinal,
        enPromo,
        descuentoPct,
        stock,
        imagenUrl
    };
}

function normalizarProducto(row) {
    const imagenesRaw = Array.isArray(row.imagenes)
        ? row.imagenes.map(String).map((s) => s.trim()).filter(Boolean)
        : [];

    const portada = row.imagen_url && String(row.imagen_url).trim() !== ""
        ? String(row.imagen_url).trim()
        : (imagenesRaw[0] || "");

    const galeria = [...imagenesRaw];
    if (portada && !galeria.includes(portada)) {
        galeria.unshift(portada);
    }

    const variantesRaw = Array.isArray(row.variantes) ? row.variantes : [];
    const variantes = variantesRaw
        .filter((v) => v && typeof v === "object")
        .map(normalizarVariante);

    const precios = variantes
        .map((v) => v.precioFinal)
        .filter((p) => p > 0);

    const precioBase = precios.length > 0
        ? Math.min(...precios)
        : (Number(row.precio ?? 0) || 0);

    const stockTotal = variantes.length > 0
        ? variantes.reduce((acc, v) => acc + v.stock, 0)
        : (Number(row.stock ?? 0) || 0);

    const tienePromo = variantes.some((v) => v.enPromo && v.descuentoPct > 0);

    const camposConfig = row.campos_config && typeof row.campos_config === "object"
        ? row.campos_config
        : {};

    const campos = Array.isArray(camposConfig.campos)
        ? camposConfig.campos.map(String)
        : [];

    const colores = Array.isArray(camposConfig.colores)
        ? camposConfig.colores.map(String).filter(Boolean)
        : [];

    const permitirTextoEImagen = Boolean(camposConfig.permitir_texto_e_imagen);

    return {
        id: row.id,
        nombre: row.nombre ? String(row.nombre) : "Producto sin nombre",
        descripcion: row.descripcion ? String(row.descripcion) : "",
        portada,
        imagenes: galeria,
        variantes,
        precioBase,
        stockTotal,
        tienePromo,
        esTemporada: Boolean(row.es_temporada),
        campos,
        colores,
        permitirTextoEImagen
    };
}

async function cargarCatalogo() {
    const grid = document.getElementById("productsGrid");
    if (!grid) return;

    try {
        const { data, error } = await _supabase
            .from("Productos")
            .select("*")
            .eq("activo", true)
            .order("es_temporada", { ascending: false })
            .order("created_at", { ascending: false });

        if (error) {
            console.error("Error al cargar catálogo:", error);
            grid.innerHTML = `<p class="catalog-status">No se pudo cargar el catálogo en este momento.</p>`;
            return;
        }

        productosPublicados = (data || []).map(normalizarProducto);
        renderizarCatalogo(productosPublicados);
    } catch (err) {
        console.error("Error inesperado cargando catálogo:", err);
        grid.innerHTML = `<p class="catalog-status">No se pudo cargar el catálogo en este momento.</p>`;
    }
}

function crearCardProductoHTML(prod, idxOriginal) {
    const prefijoPrecio = prod.variantes.length > 1 ? "Desde $" : "$";
    const textoPrecio = `${prefijoPrecio}${formatearEnteroODecimal(prod.precioBase)} MXN`;
    const sinStock = prod.stockTotal <= 0;
    const imgSrc = prod.portada || "https://via.placeholder.com/200?text=Laser+GVD";

    return `
        <div class="product-card">
            <div class="product-img-wrapper">
                <img src="${imgSrc}" alt="${escaparHtml(prod.nombre)}" onerror="this.src='https://via.placeholder.com/200?text=Laser+GVD'">
                ${prod.esTemporada ? `<span class="badge-temporada">Temporada</span>` : ""}
                ${prod.tienePromo ? `<span class="badge-promo">Promo</span>` : ""}
            </div>
            <div class="product-info">
                <h3>${escaparHtml(prod.nombre)}</h3>
                <div class="price-row">
                    <span class="price">${textoPrecio}</span>
                </div>
                <span class="stock-label ${sinStock ? "sin-stock" : ""}">
                    ${sinStock ? "Agotado" : `Stock: ${prod.stockTotal}`}
                </span>
                <button class="btn-detail" ${sinStock ? "disabled" : ""} onclick="abrirProductoPorIndice(${idxOriginal})">
                    ${sinStock ? "Sin existencias" : "Ver Producto / Encargar"}
                </button>
            </div>
        </div>
    `;
}

function renderizarCatalogo(lista) {
    const seasonBox = document.getElementById("seasonCatalogBox");
    const seasonGrid = document.getElementById("seasonProductsGrid");
    const generalGrid = document.getElementById("productsGrid");
    if (!generalGrid) return;

    if (!lista || lista.length === 0) {
        if (seasonBox) seasonBox.style.display = "none";
        if (seasonGrid) seasonGrid.innerHTML = "";
        generalGrid.innerHTML = `<p class="catalog-status">Pronto publicaremos nuevos productos aquí.</p>`;
        return;
    }

    const conIndice = lista.map((prod, idxOriginal) => ({ prod, idxOriginal }));
    const deTemporada = conIndice.filter(({ prod }) => prod.esTemporada === true);
    const normales = conIndice.filter(({ prod }) => prod.esTemporada !== true);

    if (seasonBox && seasonGrid) {
        if (deTemporada.length > 0) {
            seasonBox.style.display = "block";
            seasonGrid.innerHTML = deTemporada
                .map(({ prod, idxOriginal }) => crearCardProductoHTML(prod, idxOriginal))
                .join("");
        } else {
            seasonBox.style.display = "none";
            seasonGrid.innerHTML = "";
        }
    }

    if (normales.length === 0) {
        generalGrid.innerHTML = `<p class="catalog-status">Más productos generales próximamente.</p>`;
    } else {
        generalGrid.innerHTML = normales
            .map(({ prod, idxOriginal }) => crearCardProductoHTML(prod, idxOriginal))
            .join("");
    }
}

function escaparHtml(texto) {
    return String(texto)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

function abrirProductoPorIndice(idx) {
    const prod = productosPublicados[idx];
    if (!prod) return;
    openModalWithProduct(prod);
}

function obtenerGaleriaCompleta(prod) {
    const lista = [...(prod.imagenes || [])];
    for (const v of (prod.variantes || [])) {
        if (v.imagenUrl && !lista.includes(v.imagenUrl)) {
            lista.push(v.imagenUrl);
        }
    }
    return lista;
}

function renderizarCarrusel(prod, fotoPrioritaria) {
    const carouselEl = document.getElementById("modalCarousel");
    const mainImg = document.getElementById("carouselMainImg");
    const dotsEl = document.getElementById("carouselDots");

    const lista = obtenerGaleriaCompleta(prod);

    if (lista.length === 0) {
        carouselEl.style.display = "none";
        return;
    }

    if (fotoPrioritaria && lista.includes(fotoPrioritaria)) {
        slideActualCarrusel = lista.indexOf(fotoPrioritaria);
    } else if (slideActualCarrusel >= lista.length) {
        slideActualCarrusel = 0;
    }

    carouselEl.style.display = "block";
    mainImg.src = lista[slideActualCarrusel];

    const prevBtn = carouselEl.querySelector(".carousel-nav.prev");
    const nextBtn = carouselEl.querySelector(".carousel-nav.next");
    const multiple = lista.length > 1;
    prevBtn.style.display = multiple ? "block" : "none";
    nextBtn.style.display = multiple ? "block" : "none";

    dotsEl.style.display = multiple ? "flex" : "none";
    dotsEl.innerHTML = lista.map((_, i) => `
        <button type="button" class="carousel-dot ${i === slideActualCarrusel ? "activa" : ""}" onclick="seleccionarSlideCarrusel(${i})" aria-label="Foto ${i + 1}"></button>
    `).join("");
}

function seleccionarSlideCarrusel(i) {
    if (!productoActual) return;
    const lista = obtenerGaleriaCompleta(productoActual);
    if (i < 0 || i >= lista.length) return;
    slideActualCarrusel = i;
    document.getElementById("carouselMainImg").src = lista[i];
    const dots = document.querySelectorAll("#carouselDots .carousel-dot");
    dots.forEach((d, idx) => d.classList.toggle("activa", idx === i));
}

function cambiarSlideCarrusel(delta) {
    if (!productoActual) return;
    const lista = obtenerGaleriaCompleta(productoActual);
    if (lista.length <= 1) return;
    slideActualCarrusel = (slideActualCarrusel + delta + lista.length) % lista.length;
    seleccionarSlideCarrusel(slideActualCarrusel);
}

function getVarianteActualDraft() {
    if (!productoActual || productoActual.variantes.length === 0) return null;
    return productoActual.variantes[indiceVarianteDraft] || productoActual.variantes[0];
}

function actualizarTextoVarianteSeleccionada() {
    const el = document.getElementById("selectedVariantText");
    if (!el) return;
    const v = getVarianteActualDraft();
    el.innerText = v ? `[${v.nombre} - $${formatearEnteroODecimal(v.precioFinal)}]` : "";
}

function renderizarSelectorVariantes() {
    const thumbsGrid = document.getElementById("variantThumbsGrid");
    const chipsGrid = document.getElementById("variantChipsGrid");
    const variantes = productoActual.variantes || [];

    actualizarTextoVarianteSeleccionada();

    if (variantes.length === 0) {
        thumbsGrid.style.display = "none";
        chipsGrid.innerHTML = `<span class="stock-label">Precio único</span>`;
        return;
    }

    const variantesConFoto = variantes
        .map((v, idx) => ({ ...v, idx }))
        .filter((v) => Boolean(v.imagenUrl));

    if (variantesConFoto.length > 0) {
        thumbsGrid.style.display = "flex";
        thumbsGrid.innerHTML = variantesConFoto.map((v) => `
            <button type="button"
                class="variant-thumb-btn ${v.idx === indiceVarianteDraft ? "activa" : ""}"
                title="${escaparHtml(v.nombre)}"
                onclick="seleccionarVarianteDraft(${v.idx})">
                <img src="${v.imagenUrl}" alt="${escaparHtml(v.nombre)}">
            </button>
        `).join("");
    } else {
        thumbsGrid.style.display = "none";
    }

    chipsGrid.innerHTML = variantes.map((v, idx) => {
        const promoTxt = v.enPromo && v.descuentoPct > 0 ? ` (-${formatearEnteroODecimal(v.descuentoPct)}%)` : "";
        const sinStock = v.stock <= 0;
        return `
            <button type="button"
                class="variant-chip ${idx === indiceVarianteDraft ? "activa" : ""}"
                ${sinStock ? "disabled" : ""}
                onclick="seleccionarVarianteDraft(${idx})">
                ${escaparHtml(v.nombre)} · $${formatearEnteroODecimal(v.precioFinal)}${promoTxt}${sinStock ? " (Agotado)" : ""}
            </button>
        `;
    }).join("");
}

function seleccionarVarianteDraft(idx) {
    if (!productoActual || !productoActual.variantes[idx]) return;
    indiceVarianteDraft = idx;
    const v = productoActual.variantes[idx];
    const maxStock = v.stock > 0 ? v.stock : 1;
    if (cantidadDraft > maxStock) {
        cantidadDraft = maxStock;
        document.getElementById("draftQtyValue").innerText = String(cantidadDraft);
    }
    renderizarSelectorVariantes();
    actualizarCabeceraPrecioStock();
    if (v.imagenUrl) {
        renderizarCarrusel(productoActual, v.imagenUrl);
    }
}

function ajustarCantidadDraft(delta) {
    const v = getVarianteActualDraft();
    const limiteStock = v ? Math.max(1, v.stock) : Math.max(1, productoActual.stockTotal);
    cantidadDraft = Math.min(limiteStock, Math.max(1, cantidadDraft + delta));
    document.getElementById("draftQtyValue").innerText = String(cantidadDraft);
}

function actualizarCabeceraPrecioStock() {
    const priceEl = document.getElementById("modalPrice");
    const origEl = document.getElementById("modalOriginalPrice");
    const badgeEl = document.getElementById("modalPromoBadge");
    const stockEl = document.getElementById("modalStock");

    const v = getVarianteActualDraft();
    if (v) {
        priceEl.innerText = `$${formatearDecimal(v.precioFinal)} MXN`;
        if (v.enPromo && v.descuentoPct > 0) {
            origEl.innerText = `$${formatearDecimal(v.precioOriginal)} MXN`;
            origEl.style.display = "inline";
            badgeEl.innerText = `-${formatearEnteroODecimal(v.descuentoPct)}%`;
            badgeEl.style.display = "inline";
        } else {
            origEl.style.display = "none";
            badgeEl.style.display = "none";
        }
        stockEl.innerText = v.stock > 0 ? `Disponible en variante: ${v.stock}` : "Variante agotada";
        stockEl.classList.toggle("sin-stock", v.stock <= 0);
    } else {
        priceEl.innerText = `$${formatearDecimal(productoActual.precioBase)} MXN`;
        origEl.style.display = "none";
        badgeEl.style.display = "none";
        stockEl.innerText = productoActual.stockTotal > 0 ? `Disponible: ${productoActual.stockTotal}` : "Agotado";
        stockEl.classList.toggle("sin-stock", productoActual.stockTotal <= 0);
    }
}

function calcularTotalPedido() {
    return piezasAgregadas.reduce((acc, item) => acc + (Number(item.precioUnitario) || 0), 0);
}

function actualizarTotalEnPantalla() {
    const total = calcularTotalPedido();
    document.getElementById("modalTotalAmount").innerText = `$${formatearDecimal(total)} MXN`;
    document.getElementById("addedItemsCount").innerText = String(piezasAgregadas.length);

    const submitBtn = document.getElementById("btnSubmitOrder");
    submitBtn.disabled = piezasAgregadas.length === 0 || total <= 0;
}

function crearPiezaDesdeEstadoActual() {
    const v = getVarianteActualDraft();
    const colorGroup = document.getElementById("colorGroup");
    const colorSelect = document.getElementById("colorSelect");
    const colorElegido = colorGroup.style.display !== "none" ? colorSelect.value : "";

    const nombreVariante = v ? v.nombre : productoActual.nombre;
    const precioUnitario = v ? Number(v.precioFinal) : Number(productoActual.precioBase);

    return {
        uid: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        varianteNombre: nombreVariante,
        color: colorElegido,
        precioUnitario,
        expandido: false,
        datos: {
            nombre: "",
            frase: "",
            telefono: "",
            imagenBase64: null
        }
    };
}

function agregarPiezasAlPedido() {
    if (!productoActual) return;

    const v = getVarianteActualDraft();
    const stockDisponible = v ? v.stock : productoActual.stockTotal;
    if (stockDisponible <= 0) {
        alert("No hay stock disponible para esta selección.");
        return;
    }

    const yaAgregadasMismaVariante = v
        ? piezasAgregadas.filter((p) => p.varianteNombre === v.nombre).length
        : piezasAgregadas.length;

    const restantes = stockDisponible - yaAgregadasMismaVariante;
    if (restantes <= 0) {
        alert("Ya agregaste el máximo de piezas disponibles para esta opción.");
        return;
    }

    const cantidadAInsertar = Math.min(cantidadDraft, restantes);
    for (let i = 0; i < cantidadAInsertar; i++) {
        const nuevaPieza = crearPiezaDesdeEstadoActual();
        if (piezasAgregadas.length === 0 && i === 0 && productoTieneCampos()) {
            nuevaPieza.expandido = true;
        }
        piezasAgregadas.push(nuevaPieza);
    }

    cantidadDraft = 1;
    document.getElementById("draftQtyValue").innerText = "1";

    renderizarPiezasAgregadas();
    actualizarTotalEnPantalla();
}

function eliminarPieza(uid) {
    piezasAgregadas = piezasAgregadas.filter((p) => p.uid !== uid);
    renderizarPiezasAgregadas();
    actualizarTotalEnPantalla();
}

function toggleExpandirPieza(uid) {
    const pieza = piezasAgregadas.find((p) => p.uid === uid);
    if (!pieza) return;
    pieza.expandido = !pieza.expandido;
    renderizarPiezasAgregadas();
}

function productoTieneCampos() {
    return Boolean(productoActual && Array.isArray(productoActual.campos) && productoActual.campos.length > 0);
}

function piezaEstaCompleta(pieza) {
    if (!productoTieneCampos()) return true;
    const campos = productoActual.campos;
    const d = pieza.datos;

    if (campos.includes("nombre") && !d.nombre.trim()) return false;
    if (campos.includes("telefono") && !d.telefono.trim()) return false;

    const tieneFrase = campos.includes("frase");
    const tieneImagen = campos.includes("imagen");

    if (tieneFrase && tieneImagen) {
        if (productoActual.permitirTextoEImagen) {
            return Boolean(d.frase.trim() || d.imagenBase64);
        }
        return Boolean(d.frase.trim() || d.imagenBase64);
    }
    if (tieneFrase) {
        return Boolean(d.frase.trim());
    }
    if (tieneImagen) {
        return Boolean(d.imagenBase64);
    }
    return true;
}

function renderizarPiezasAgregadas() {
    const listaEl = document.getElementById("addedItemsList");
    if (!listaEl) return;

    if (piezasAgregadas.length === 0) {
        listaEl.innerHTML = `<p class="catalog-status" style="padding: 8px 0;">Aún no has agregado piezas.</p>`;
        return;
    }

    const tieneCampos = productoTieneCampos();
    const campos = productoActual.campos || [];
    const mostrarNombre = campos.includes("nombre");
    const mostrarFrase = campos.includes("frase");
    const mostrarTelefono = campos.includes("telefono");
    const mostrarImagen = campos.includes("imagen");
    const puedeAmbos = mostrarFrase && mostrarImagen && productoActual.permitirTextoEImagen;

    listaEl.innerHTML = piezasAgregadas.map((pieza, index) => {
        const etiquetaVariante = pieza.color
            ? `${pieza.varianteNombre} (${pieza.color})`
            : pieza.varianteNombre;
        const completa = piezaEstaCompleta(pieza);

        const fraseBloqueada = !puedeAmbos && mostrarImagen && Boolean(pieza.datos.imagenBase64);
        const imagenBloqueada = !puedeAmbos && mostrarFrase && Boolean(pieza.datos.frase.trim());

        let formularioHtml = "";
        if (pieza.expandido && tieneCampos) {
            formularioHtml = `
                <div class="added-item-form">
                    ${mostrarNombre ? `
                        <div class="form-group">
                            <label>Nombre:</label>
                            <input type="text" value="${escaparHtml(pieza.datos.nombre)}" placeholder="Ej. Max / Dedicatoria"
                                oninput="actualizarCampoPieza('${pieza.uid}', 'nombre', this.value)">
                        </div>
                    ` : ""}
                    ${mostrarFrase ? `
                        <div class="form-group ${fraseBloqueada ? "field-disabled" : ""}">
                            <label>Frase / Texto:</label>
                            <input type="text" value="${escaparHtml(pieza.datos.frase)}" placeholder="Escribe el texto a grabar"
                                ${fraseBloqueada ? "disabled" : ""}
                                oninput="actualizarCampoPieza('${pieza.uid}', 'frase', this.value)">
                        </div>
                    ` : ""}
                    ${mostrarTelefono ? `
                        <div class="form-group">
                            <label>Teléfono:</label>
                            <input type="text" value="${escaparHtml(pieza.datos.telefono)}" placeholder="Ej. 646 123 4567"
                                oninput="actualizarCampoPieza('${pieza.uid}', 'telefono', this.value)">
                        </div>
                    ` : ""}
                    ${mostrarImagen ? `
                        <div class="form-group ${imagenBloqueada ? "field-disabled" : ""}">
                            <label>Imagen de referencia:</label>
                            <input type="file" accept="image/*" ${imagenBloqueada ? "disabled" : ""} onchange="subirImagenPieza(event, '${pieza.uid}')">
                            ${pieza.datos.imagenBase64 ? `
                                <div class="preview-container">
                                    <img src="${pieza.datos.imagenBase64}" alt="Vista previa">
                                    <button type="button" class="remove-img-btn" onclick="quitarImagenPieza('${pieza.uid}')">&times;</button>
                                </div>
                            ` : ""}
                        </div>
                    ` : ""}
                </div>
            `;
        }

        return `
            <div class="added-item-card">
                <div class="added-item-header">
                    <span class="added-item-title">1x ${escaparHtml(etiquetaVariante)} (#${index + 1}) · $${formatearEnteroODecimal(pieza.precioUnitario)}</span>
                    <div class="added-item-actions">
                        ${tieneCampos ? `
                            <button type="button" class="btn-customize-toggle ${completa ? "listo" : ""}" onclick="toggleExpandirPieza('${pieza.uid}')">
                                ${completa ? "Personalizado ✓" : (pieza.expandido ? "Ocultar ▴" : "Personalizar ▾")}
                            </button>
                        ` : ""}
                        <button type="button" class="btn-remove-item" onclick="eliminarPieza('${pieza.uid}')" title="Quitar">🗑</button>
                    </div>
                </div>
                ${formularioHtml}
            </div>
        `;
    }).join("");
}

function actualizarCampoPieza(uid, campo, valor) {
    const pieza = piezasAgregadas.find((p) => p.uid === uid);
    if (!pieza) return;
    pieza.datos[campo] = valor;

    const campos = productoActual ? productoActual.campos : [];
    const puedeAmbos = campos.includes("frase") && campos.includes("imagen") && productoActual.permitirTextoEImagen;

    if (campo === "frase" && !puedeAmbos && campos.includes("imagen")) {
        renderizarPiezasAgregadas();
        return;
    }

    const completa = piezaEstaCompleta(pieza);
    const card = document.querySelector(`.added-item-card [onclick="toggleExpandirPieza('${uid}')"]`);
    if (card) {
        card.classList.toggle("listo", completa);
        if (completa) {
            card.innerText = "Personalizado ✓";
        }
    }
}

function subirImagenPieza(event, uid) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const pieza = piezasAgregadas.find((p) => p.uid === uid);
        if (!pieza) return;
        pieza.datos.imagenBase64 = e.target.result;

        const campos = productoActual ? productoActual.campos : [];
        const puedeAmbos = campos.includes("frase") && campos.includes("imagen") && productoActual.permitirTextoEImagen;
        if (!puedeAmbos && campos.includes("frase")) {
            pieza.datos.frase = "";
        }
        renderizarPiezasAgregadas();
    };
    reader.readAsDataURL(file);
}

function quitarImagenPieza(uid) {
    const pieza = piezasAgregadas.find((p) => p.uid === uid);
    if (!pieza) return;
    pieza.datos.imagenBase64 = null;
    renderizarPiezasAgregadas();
}

function openModalWithProduct(prod) {
    productoActual = prod;
    slideActualCarrusel = 0;
    cantidadDraft = 1;
    piezasAgregadas = [];

    const primerConStock = prod.variantes.findIndex((v) => v.stock > 0);
    indiceVarianteDraft = primerConStock >= 0 ? primerConStock : 0;

    document.getElementById("draftQtyValue").innerText = "1";
    document.getElementById("modalTitle").innerText = prod.nombre;
    document.getElementById("modalDesc").innerText = prod.descripcion
        ? prod.descripcion
        : "Pieza personalizada mediante corte y grabado láser de alta precisión.";

    // El aviso de imagen con texto editada solo aparece cuando ambos campos ('imagen' y 'frase') están activos y permitidos
    const notaImagen = document.getElementById("imageConditionNote");
    const mostrarNotaTextoImagen =
        prod.campos.includes("imagen") &&
        prod.campos.includes("frase") &&
        prod.permitirTextoEImagen;
    notaImagen.style.display = mostrarNotaTextoImagen ? "block" : "none";

    const colorGroup = document.getElementById("colorGroup");
    const colorSelect = document.getElementById("colorSelect");
    const tieneColor = prod.campos.includes("color") && prod.colores.length > 0;
    colorGroup.style.display = tieneColor ? "flex" : "none";
    if (tieneColor) {
        colorSelect.innerHTML = prod.colores
            .map((c) => `<option value="${escaparHtml(c)}">${escaparHtml(c)}</option>`)
            .join("");
    }

    renderizarSelectorVariantes();
    actualizarCabeceraPrecioStock();

    const vInicial = getVarianteActualDraft();
    renderizarCarrusel(prod, vInicial && vInicial.imagenUrl ? vInicial.imagenUrl : null);

    if (prod.stockTotal > 0) {
        const piezaInicial = crearPiezaDesdeEstadoActual();
        if (productoTieneCampos()) {
            piezaInicial.expandido = true;
        }
        piezasAgregadas.push(piezaInicial);
    }

    renderizarPiezasAgregadas();
    actualizarTotalEnPantalla();

    document.getElementById("productModal").style.display = "flex";
}

function closeModal() {
    document.getElementById("productModal").style.display = "none";
    piezasAgregadas = [];
    productoActual = null;
}

window.onclick = function(event) {
    const modal = document.getElementById("productModal");
    if (event.target === modal) {
        closeModal();
    }
};

async function realizarEncargo(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!productoActual || piezasAgregadas.length === 0) return;

    const incompletas = piezasAgregadas.filter((p) => !piezaEstaCompleta(p));
    if (incompletas.length > 0) {
        incompletas[0].expandido = true;
        renderizarPiezasAgregadas();
        alert("Completa los datos de personalización de todas las piezas agregadas antes de continuar.");
        return;
    }

    const totalPedido = calcularTotalPedido();
    const listaImagenes = [];

    const resumenPiezas = piezasAgregadas.map((p, idx) => {
        const partes = [`#${idx + 1}: ${p.varianteNombre}`];
        if (p.color) partes.push(`Color: ${p.color}`);
        if (p.datos.nombre.trim()) partes.push(`Nombre: ${p.datos.nombre.trim()}`);
        if (p.datos.frase.trim()) partes.push(`Frase: "${p.datos.frase.trim()}"`);
        if (p.datos.telefono.trim()) partes.push(`Tel: ${p.datos.telefono.trim()}`);
        if (p.datos.imagenBase64) {
            const numFoto = listaImagenes.length + 1;
            listaImagenes.push({
                titulo: `Pieza #${idx + 1} (${p.varianteNombre})`,
                base64: p.datos.imagenBase64
            });
            partes.push(`Imagen #${numFoto}`);
        }
        return partes.join(" | ");
    });

    const primeraImagen = listaImagenes.length > 0 ? listaImagenes[0].base64 : null;
    const numeroOrden = "GVD-" + Math.floor(1000 + Math.random() * 9000);
    const precioFinalStr = formatearEnteroODecimal(totalPedido);

    const payloadBase = {
        orden: numeroOrden,
        producto: `${productoActual.nombre} (${piezasAgregadas.length} pz)`,
        precio: precioFinalStr,
        detalle: resumenPiezas.join(" || "),
        imagenBase64: primeraImagen,
        estado: "Pendiente"
    };

    try {
        let insertRes = await _supabase
            .from("Pedidos")
            .insert([{ ...payloadBase, imagenes_json: listaImagenes }]);

        // Respaldo automático si aún no creas la columna imagenes_json en Supabase
        if (insertRes.error && String(insertRes.error.message || "").toLowerCase().includes("imagenes_json")) {
            insertRes = await _supabase
                .from("Pedidos")
                .insert([payloadBase]);
        }

        if (insertRes.error) {
            console.error("Error al guardar en Supabase:", insertRes.error);
            alert("Hubo un error al registrar el pedido en la base de datos. Inténtalo de nuevo.");
            return;
        }

        const telefonoWhatsApp = "526461378014";
        const mensaje = `¡Hola Laser GVD! 👋 Mi número de orden es *${numeroOrden}* para *${productoActual.nombre}* (${piezasAgregadas.length} pieza(s) · Total: $${precioFinalStr} MXN). Me gustaría recibir el método de pago para realizar la transferencia.`;

        const url = `https://wa.me/${telefonoWhatsApp}?text=${encodeURIComponent(mensaje)}`;
        window.open(url, "_blank");

        closeModal();
    } catch (err) {
        console.error("Excepción:", err);
        alert("Ocurrió un error inesperado al procesar el pedido.");
    }
}

document.addEventListener("DOMContentLoaded", () => {
    cargarCatalogo();
});