// Configuración de Supabase
const SUPABASE_URL = 'https://ynorgaqusydmyfqrkxij.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_-kvtZaGkQo_RRrPmDbquyA_0efoKrqp';
const _supabase = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const FRASES_PRECARGADAS = [
    "Sin frase (solo nombre y teléfono)",
    "Regrésame a casa",
    "Marca a mi mami",
    "Marca a mi papi",
    "¡Me perdí! Ayúdame a volver",
    "Soy muy querido, llámales",
    "otra"
];

let productosPublicados = [];
let productoActual = null;
let slideActualCarrusel = 0;
let fotoVarianteTemporalCarrusel = null;

let indiceVarianteDraft = 0;
let opcionesSeleccionadasDraft = {}; // { "Color": { nombre: "Sin color", extra: 0 }, "Tamaño": { nombre: "12 cm", extra: 5 } }
let cantidadDraft = 1;
let carritoOrden = [];

function formatearDecimal(valor) {
    const num = Number(valor) || 0;
    return num.toFixed(2);
}

function formatearEnteroODecimal(valor) {
    const num = Number(valor) || 0;
    return Number.isInteger(num) ? num.toString() : num.toFixed(2);
}

function normalizarVariante(v, precioProductoFallback = 0) {
    const rawOriginal = Number(v.precio_original ?? v.precio ?? precioProductoFallback ?? 0) || 0;
    const descuentoPct = Number(v.descuento_pct ?? 0) || 0;
    const enPromo = Boolean(v.en_promo) || descuentoPct > 0;
    const precioFinal = enPromo
        ? Number((rawOriginal * (1 - Math.min(Math.max(descuentoPct, 0), 99) / 100)).toFixed(2))
        : Number((v.precio_final ?? rawOriginal) || 0);
    const stock = Number(v.stock ?? 0) || 0;
    const agotado = Boolean(v.agotado);
    const imagenUrl = v.imagen_url && String(v.imagen_url).trim() !== ""
        ? String(v.imagen_url).trim()
        : null;

    return {
        nombre: v.nombre ? String(v.nombre) : "Estándar",
        precioOriginal: rawOriginal,
        precioFinal,
        enPromo,
        descuentoPct,
        stock,
        agotado,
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

    const precioRow = Number(row.precio ?? 0) || 0;
    const variantesRaw = Array.isArray(row.variantes) ? row.variantes : [];
    const variantes = variantesRaw
        .filter((v) => v && typeof v === "object")
        .map((v) => normalizarVariante(v, precioRow));

    const camposConfig = row.campos_config && typeof row.campos_config === "object"
        ? row.campos_config
        : {};

    const modoPrecio = camposConfig.modo_precio === "individual" ? "individual" : "base";

    let precioBase = precioRow;
    if (modoPrecio === "individual" && variantes.length > 0) {
        const preciosVar = variantes
            .map((v) => v.precioFinal)
            .filter((p) => p > 0);
        if (preciosVar.length > 0) {
            precioBase = Math.min(...preciosVar);
        }
    }

    const stockTotal = variantes.length > 0
        ? variantes.reduce((acc, v) => acc + v.stock, 0)
        : (Number(row.stock ?? 0) || 0);

    const tienePromo = variantes.some((v) => v.enPromo && v.descuentoPct > 0);

    const campos = Array.isArray(camposConfig.campos)
        ? camposConfig.campos.map(String)
        : [];

    // Normalizar opciones con incremento (Color, Tamaño, Acabado, etc.)
    const opcionesExtra = [];
    if (Array.isArray(camposConfig.opciones_extra)) {
        for (const op of camposConfig.opciones_extra) {
            if (!op || typeof op !== "object") continue;
            const grupo = op.grupo ? String(op.grupo).trim() : "Opción";
            const valoresRaw = Array.isArray(op.valores) ? op.valores : [];
            const valores = valoresRaw
                .filter((val) => val && typeof val === "object" && String(val.nombre || "").trim() !== "")
                .map((val) => ({
                    nombre: String(val.nombre).trim(),
                    extra: Number(val.extra ?? 0) || 0
                }));
            if (valores.length > 0) {
                opcionesExtra.push({ grupo, valores });
            }
        }
    } else if (Array.isArray(camposConfig.colores) && camposConfig.colores.length > 0) {
        // Compatibilidad con productos creados antes con solo 'colores'
        opcionesExtra.push({
            grupo: "Color",
            valores: camposConfig.colores
                .map(String)
                .filter(Boolean)
                .map((c) => ({ nombre: c, extra: 0 }))
        });
    }

    const permitirTextoEImagen = Boolean(camposConfig.permitir_texto_e_imagen);
    const agotado = Boolean(row.agotado ?? camposConfig.agotado);

    return {
        id: row.id,
        nombre: row.nombre ? String(row.nombre) : "Producto sin nombre",
        descripcion: row.descripcion ? String(row.descripcion) : "",
        portada,
        imagenes: galeria,
        variantes,
        precioBase,
        modoPrecio,
        stockTotal,
        agotado,
        tienePromo,
        esTemporada: Boolean(row.es_temporada),
        campos,
        opcionesExtra,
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
        actualizarIndicadoresCarrito();
    } catch (err) {
        console.error("Error inesperado cargando catálogo:", err);
        grid.innerHTML = `<p class="catalog-status">No se pudo cargar el catálogo en este momento.</p>`;
    }
}

function crearCardProductoHTML(prod, idxOriginal) {
    const hayVariosPrecios = prod.variantes.length > 1 &&
        new Set(prod.variantes.map((v) => v.precioFinal)).size > 1;
    const tieneExtrasConCosto = prod.opcionesExtra.some((g) =>
        g.valores.some((val) => val.extra > 0)
    );
    const prefijoPrecio = ((prod.modoPrecio === "individual" && hayVariosPrecios) || tieneExtrasConCosto)
        ? "Desde $"
        : "$";
    const textoPrecio = `${prefijoPrecio}${formatearEnteroODecimal(prod.precioBase)} MXN`;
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
                <button class="btn-detail" onclick="abrirProductoPorIndice(${idxOriginal})">
                    Ver Producto / Encargar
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
    fotoVarianteTemporalCarrusel = null;
    openModalWithProduct(prod);
}

function obtenerGaleriaCompleta(prod) {
    const base = [...(prod.imagenes || [])];
    if (fotoVarianteTemporalCarrusel) {
        return [
            fotoVarianteTemporalCarrusel,
            ...base.filter((u) => u !== fotoVarianteTemporalCarrusel)
        ];
    }
    return base;
}

function renderizarCarrusel(prod, fotoPrioritaria) {
    const carouselEl = document.getElementById("modalCarousel");
    const mainImg = document.getElementById("carouselMainImg");
    const dotsEl = document.getElementById("carouselDots");

    if (fotoPrioritaria !== undefined) {
        fotoVarianteTemporalCarrusel = fotoPrioritaria || null;
    }

    const lista = obtenerGaleriaCompleta(prod);

    if (lista.length === 0) {
        carouselEl.style.display = "none";
        return;
    }

    if (fotoPrioritaria && lista.includes(fotoPrioritaria)) {
        slideActualCarrusel = 0;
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
    fotoVarianteTemporalCarrusel = null;
    const lista = obtenerGaleriaCompleta(productoActual);
    if (i < 0 || i >= lista.length) return;
    slideActualCarrusel = i;
    document.getElementById("carouselMainImg").src = lista[i];
    const dots = document.querySelectorAll("#carouselDots .carousel-dot");
    dots.forEach((d, idx) => d.classList.toggle("activa", idx === i));
}

function cambiarSlideCarrusel(delta) {
    if (!productoActual) return;
    const estabaMostrandoVariante = Boolean(fotoVarianteTemporalCarrusel);
    fotoVarianteTemporalCarrusel = null;

    const lista = obtenerGaleriaCompleta(productoActual);
    if (lista.length === 0) return;

    if (estabaMostrandoVariante) {
        slideActualCarrusel = delta < 0 ? lista.length - 1 : 0;
    } else if (lista.length > 1) {
        slideActualCarrusel = (slideActualCarrusel + delta + lista.length) % lista.length;
    } else {
        slideActualCarrusel = 0;
    }
    seleccionarSlideCarrusel(slideActualCarrusel);
}

function getVarianteActualDraft() {
    if (!productoActual || productoActual.variantes.length === 0) return null;
    return productoActual.variantes[indiceVarianteDraft] || productoActual.variantes[0];
}

function calcularExtraOpcionesSeleccionadas() {
    let sumaExtra = 0;
    for (const key of Object.keys(opcionesSeleccionadasDraft)) {
        const sel = opcionesSeleccionadasDraft[key];
        if (sel && Number(sel.extra) > 0) {
            sumaExtra += Number(sel.extra);
        }
    }
    return sumaExtra;
}

// Precio base (o precio individual si aplica) + suma de incrementos de opciones (Color, Tamaño, etc.)
function obtenerPrecioUnitarioDraft(varianteOverride = null) {
    if (!productoActual) return 0;
    const v = varianteOverride || getVarianteActualDraft();
    let base = Number(productoActual.precioBase) || 0;

    if (v) {
        if (productoActual.modoPrecio === "individual" && v.precioFinal > 0) {
            base = Number(v.precioFinal);
        } else if (v.enPromo && v.descuentoPct > 0 && v.precioFinal > 0) {
            base = Number(v.precioFinal);
        }
    }

    return Number((base + calcularExtraOpcionesSeleccionadas()).toFixed(2));
}

function actualizarTextoVarianteSeleccionada() {
    const el = document.getElementById("selectedVariantText");
    if (!el) return;
    const v = getVarianteActualDraft();
    if (!v) {
        el.innerText = "";
        return;
    }
    if (productoActual.modoPrecio === "individual") {
        const precioVar = Number(v.precioFinal) || Number(productoActual.precioBase) || 0;
        el.innerText = `[${v.nombre} - $${formatearEnteroODecimal(precioVar)}]`;
    } else {
        el.innerText = `[${v.nombre}]`;
    }
}

function renderizarSelectorVariantes() {
    const thumbsGrid = document.getElementById("variantThumbsGrid");
    const chipsGrid = document.getElementById("variantChipsGrid");
    const variantes = productoActual.variantes || [];

    actualizarTextoVarianteSeleccionada();

    if (variantes.length === 0) {
        thumbsGrid.style.display = "none";
        chipsGrid.innerHTML = `<span class="stock-label">Presentación estándar</span>`;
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

    const esPrecioIndividual = productoActual.modoPrecio === "individual";

    chipsGrid.innerHTML = variantes.map((v, idx) => {
        const tienePromoVar = v.enPromo && v.descuentoPct > 0;
        let etiquetaPrecio = "";
        if (esPrecioIndividual) {
            const pIndividual = Number(v.precioFinal) || Number(productoActual.precioBase) || 0;
            etiquetaPrecio = ` · $${formatearEnteroODecimal(pIndividual)}`;
        } else if (tienePromoVar) {
            etiquetaPrecio = ` · $${formatearEnteroODecimal(v.precioFinal)}`;
        }
        const promoTxt = tienePromoVar
            ? ` (-${formatearEnteroODecimal(v.descuentoPct)}%)`
            : "";

        return `
            <button type="button"
                class="variant-chip ${idx === indiceVarianteDraft ? "activa" : ""}"
                onclick="seleccionarVarianteDraft(${idx})">
                ${escaparHtml(v.nombre)}${etiquetaPrecio}${promoTxt}${v.agotado ? " (Agotado)" : ""}
            </button>
        `;
    }).join("");
}

function renderizarSelectoresOpcionesExtra() {
    const container = document.getElementById("extraOptionsContainer");
    if (!container) return;

    const opciones = productoActual.opcionesExtra || [];
    opcionesSeleccionadasDraft = {};

    if (opciones.length === 0) {
        container.style.display = "none";
        container.innerHTML = "";
        return;
    }

    container.style.display = "flex";
    container.innerHTML = opciones.map((op, idxGrupo) => {
        const primero = op.valores[0];
        if (primero) {
            opcionesSeleccionadasDraft[op.grupo] = {
                nombre: primero.nombre,
                extra: Number(primero.extra) || 0
            };
        }

        return `
            <div class="form-group">
                <label>${escaparHtml(op.grupo)}:</label>
                <select onchange="cambiarOpcionExtraDraft(${idxGrupo}, this.selectedIndex)">
                    ${op.valores.map((val) => {
                        const extraNum = Number(val.extra) || 0;
                        const sufijo = extraNum > 0
                            ? ` (+$${formatearEnteroODecimal(extraNum)})`
                            : "";
                        return `<option value="${escaparHtml(val.nombre)}">${escaparHtml(val.nombre)}${sufijo}</option>`;
                    }).join("")}
                </select>
            </div>
        `;
    }).join("");
}

function cambiarOpcionExtraDraft(idxGrupo, idxValor) {
    if (!productoActual) return;
    const grupoObj = productoActual.opcionesExtra[idxGrupo];
    if (!grupoObj || !grupoObj.valores[idxValor]) return;

    const valObj = grupoObj.valores[idxValor];
    opcionesSeleccionadasDraft[grupoObj.grupo] = {
        nombre: valObj.nombre,
        extra: Number(valObj.extra) || 0
    };

    actualizarCabeceraPrecioStock();
}

function seleccionarVarianteDraft(idx) {
    if (!productoActual || !productoActual.variantes[idx]) return;
    indiceVarianteDraft = idx;
    renderizarSelectorVariantes();
    actualizarCabeceraPrecioStock();

    const v = getVarianteActualDraft();
    if (v && v.imagenUrl) {
        renderizarCarrusel(productoActual, v.imagenUrl);
    } else if (fotoVarianteTemporalCarrusel) {
        renderizarCarrusel(productoActual, null);
    }
}

function ajustarCantidadDraft(delta) {
    cantidadDraft = Math.max(1, cantidadDraft + delta);
    document.getElementById("draftQtyValue").innerText = String(cantidadDraft);
}

function actualizarCabeceraPrecioStock() {
    const priceEl = document.getElementById("modalPrice");
    const stockEl = document.getElementById("modalStock");
    const btnAdd = document.getElementById("btnAgregarPieza");

    const v = getVarianteActualDraft();
    const precio = obtenerPrecioUnitarioDraft(v);
    priceEl.innerText = `$${formatearDecimal(precio)} MXN`;

    const estaAgotado = productoActual.agotado || (v ? v.agotado : false);

    if (estaAgotado) {
        stockEl.innerText = "Agotado por el momento";
        stockEl.classList.add("sin-stock");
        btnAdd.disabled = true;
    } else if (v && v.stock > 0) {
        stockEl.innerText = `Disponible: ${v.stock}`;
        stockEl.classList.remove("sin-stock");
        btnAdd.disabled = false;
    } else if (!v && productoActual.stockTotal > 0) {
        stockEl.innerText = `Disponible: ${productoActual.stockTotal}`;
        stockEl.classList.remove("sin-stock");
        btnAdd.disabled = false;
    } else {
        stockEl.innerText = "Disponible bajo pedido";
        stockEl.classList.remove("sin-stock");
        btnAdd.disabled = false;
    }
}

function calcularTotalCarrito() {
    return carritoOrden.reduce((acc, item) => acc + (Number(item.precioUnitario) || 0), 0);
}

function actualizarIndicadoresCarrito() {
    const total = calcularTotalCarrito();
    const count = carritoOrden.length;
    const textoTotal = `$${formatearDecimal(total)} MXN`;

    const badgeTop = document.getElementById("cartBadgeCount");
    const modalSummary = document.getElementById("modalCartSummary");
    const modalCount = document.getElementById("modalCartCount");
    const cartTotal = document.getElementById("cartTotalAmount");
    const submitBtn = document.getElementById("btnSubmitOrder");

    if (badgeTop) badgeTop.innerText = String(count);
    if (modalSummary) modalSummary.innerText = textoTotal;
    if (modalCount) modalCount.innerText = String(count);
    if (cartTotal) cartTotal.innerText = textoTotal;
    if (submitBtn) submitBtn.disabled = count === 0 || total <= 0;
}

function crearPiezaCarritoDesdeEstadoActual() {
    const v = getVarianteActualDraft();
    const nombreVariante = v ? v.nombre : "Estándar";
    const precioUnitario = obtenerPrecioUnitarioDraft(v);
    const campos = [...(productoActual.campos || [])];

    const resumenOpciones = [];
    for (const [grupo, sel] of Object.entries(opcionesSeleccionadasDraft)) {
        if (sel && sel.nombre) {
            resumenOpciones.push(`${grupo}: ${sel.nombre}`);
        }
    }

    return {
        uid: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        productoId: productoActual.id,
        productoNombre: productoActual.nombre,
        varianteNombre: nombreVariante,
        opcionesTexto: resumenOpciones.join(" · "),
        precioUnitario,
        campos,
        permitirTextoEImagen: Boolean(productoActual.permitirTextoEImagen),
        expandido: campos.length > 0,
        datos: {
            nombre: "",
            frase: "",
            frasePreset: "Sin frase (solo nombre y teléfono)",
            telefono: "",
            imagenBase64: null
        }
    };
}

function agregarPiezasAlCarrito() {
    if (!productoActual) return;
    const v = getVarianteActualDraft();
    if (productoActual.agotado || (v && v.agotado)) {
        alert("Este producto o variante está marcado como agotado.");
        return;
    }

    for (let i = 0; i < cantidadDraft; i++) {
        carritoOrden.push(crearPiezaCarritoDesdeEstadoActual());
    }

    const agregadas = cantidadDraft;
    cantidadDraft = 1;
    document.getElementById("draftQtyValue").innerText = "1";

    actualizarIndicadoresCarrito();
    alert(`Se agregaron ${agregadas} pieza(s) de "${productoActual.nombre}" al carrito.`);
}

function abrirCarrito() {
    closeModal();
    renderizarItemsCarrito();
    actualizarIndicadoresCarrito();
    document.getElementById("cartModal").style.display = "flex";
}

function cerrarCarrito() {
    document.getElementById("cartModal").style.display = "none";
}

function eliminarItemCarrito(uid) {
    carritoOrden = carritoOrden.filter((p) => p.uid !== uid);
    renderizarItemsCarrito();
    actualizarIndicadoresCarrito();
}

function toggleExpandirItemCarrito(uid) {
    const item = carritoOrden.find((p) => p.uid === uid);
    if (!item) return;
    item.expandido = !item.expandido;
    renderizarItemsCarrito();
}

function itemEstaCompleto(item) {
    const campos = item.campos || [];
    if (campos.length === 0) return true;
    const d = item.datos;

    if (campos.includes("nombre") && !d.nombre.trim()) return false;
    if (campos.includes("telefono") && !d.telefono.trim()) return false;

    const tieneFrase = campos.includes("frase");
    const tieneImagen = campos.includes("imagen");

    if (tieneImagen && !tieneFrase) {
        return Boolean(d.imagenBase64);
    }
    return true;
}

function cambiarPresetFraseItem(uid, presetValor) {
    const item = carritoOrden.find((p) => p.uid === uid);
    if (!item) return;
    item.datos.frasePreset = presetValor;

    if (presetValor === "Sin frase (solo nombre y teléfono)") {
        item.datos.frase = "";
    } else if (presetValor !== "otra") {
        item.datos.frase = presetValor;
    } else {
        item.datos.frase = "";
    }

    renderizarItemsCarrito();
    actualizarEstadoCompletoItemDom(uid);
}

function actualizarEstadoCompletoItemDom(uid) {
    const item = carritoOrden.find((p) => p.uid === uid);
    if (!item) return;
    const completa = itemEstaCompleto(item);
    const toggleBtn = document.querySelector(`[data-item-uid="${uid}"] .btn-customize-toggle`);
    if (toggleBtn) {
        toggleBtn.classList.toggle("listo", completa);
        toggleBtn.innerText = completa
            ? "Personalizado ✓"
            : (item.expandido ? "Ocultar ▴" : "Personalizar ▾");
    }
}

function renderizarItemsCarrito() {
    const listaEl = document.getElementById("cartItemsList");
    if (!listaEl) return;

    if (carritoOrden.length === 0) {
        listaEl.innerHTML = `<p class="catalog-status" style="padding: 12px 0;">Tu carrito está vacío. Agrega productos desde el catálogo.</p>`;
        return;
    }

    listaEl.innerHTML = carritoOrden.map((item, index) => {
        const campos = item.campos || [];
        const tieneCampos = campos.length > 0;
        const mostrarNombre = campos.includes("nombre");
        const mostrarFrase = campos.includes("frase");
        const mostrarTelefono = campos.includes("telefono");
        const mostrarImagen = campos.includes("imagen");
        const puedeAmbos = mostrarFrase && mostrarImagen && item.permitirTextoEImagen;

        const fraseBloqueada = !puedeAmbos && mostrarImagen && Boolean(item.datos.imagenBase64);
        const imagenBloqueada = !puedeAmbos && mostrarFrase && Boolean(item.datos.frase.trim());
        const completa = itemEstaCompleto(item);

        const presetActual = item.datos.frasePreset || "Sin frase (solo nombre y teléfono)";
        const esOtraFrase = presetActual === "otra";

        const detalleOpcion = item.opcionesTexto
            ? `${item.varianteNombre} · ${item.opcionesTexto}`
            : item.varianteNombre;

        let formularioHtml = "";
        if (item.expandido && tieneCampos) {
            formularioHtml = `
                <div class="added-item-form">
                    ${mostrarNombre ? `
                        <div class="form-group">
                            <label>Nombre:</label>
                            <input type="text" value="${escaparHtml(item.datos.nombre)}" placeholder="Ej. Max"
                                oninput="actualizarCampoItemCarrito('${item.uid}', 'nombre', this.value)">
                        </div>
                    ` : ""}
                    ${mostrarFrase ? `
                        <div class="form-group ${fraseBloqueada ? "field-disabled" : ""}">
                            <label>Frase en placa (Opcional):</label>
                            <select ${fraseBloqueada ? "disabled" : ""} onchange="cambiarPresetFraseItem('${item.uid}', this.value)">
                                ${FRASES_PRECARGADAS.map((f) => {
                                    const label = f === "otra" ? "Escribir otra frase..." : f;
                                    return `<option value="${escaparHtml(f)}" ${presetActual === f ? "selected" : ""}>${escaparHtml(label)}</option>`;
                                }).join("")}
                            </select>
                            ${esOtraFrase ? `
                                <input type="text" style="margin-top: 8px;" data-frase-uid="${item.uid}"
                                    value="${escaparHtml(item.datos.frase)}"
                                    placeholder="Escribe tu frase personalizada..."
                                    ${fraseBloqueada ? "disabled" : ""}
                                    oninput="actualizarCampoItemCarrito('${item.uid}', 'frase', this.value)">
                            ` : ""}
                        </div>
                    ` : ""}
                    ${mostrarTelefono ? `
                        <div class="form-group">
                            <label>Teléfono:</label>
                            <input type="text" value="${escaparHtml(item.datos.telefono)}" placeholder="Ej. 646 123 4567"
                                oninput="actualizarCampoItemCarrito('${item.uid}', 'telefono', this.value)">
                        </div>
                    ` : ""}
                    ${mostrarImagen ? `
                        <div class="form-group ${imagenBloqueada ? "field-disabled" : ""}">
                            <label>Imagen de referencia:</label>
                            <input type="file" data-img-uid="${item.uid}" accept="image/*" ${imagenBloqueada ? "disabled" : ""} onchange="subirImagenItemCarrito(event, '${item.uid}')">
                            ${item.datos.imagenBase64 ? `
                                <div class="preview-container">
                                    <img src="${item.datos.imagenBase64}" alt="Vista previa">
                                    <button type="button" class="remove-img-btn" onclick="quitarImagenItemCarrito('${item.uid}')">&times;</button>
                                </div>
                            ` : ""}
                        </div>
                    ` : ""}
                </div>
            `;
        }

        return `
            <div class="added-item-card" data-item-uid="${item.uid}">
                <div class="added-item-header">
                    <span class="added-item-title">#${index + 1} ${escaparHtml(item.productoNombre)} (${escaparHtml(detalleOpcion)}) · $${formatearEnteroODecimal(item.precioUnitario)}</span>
                    <div class="added-item-actions">
                        ${tieneCampos ? `
                            <button type="button" class="btn-customize-toggle ${completa ? "listo" : ""}" onclick="toggleExpandirItemCarrito('${item.uid}')">
                                ${completa ? "Personalizado ✓" : (item.expandido ? "Ocultar ▴" : "Personalizar ▾")}
                            </button>
                        ` : ""}
                        <button type="button" class="btn-remove-item" onclick="eliminarItemCarrito('${item.uid}')" title="Quitar">🗑</button>
                    </div>
                </div>
                ${formularioHtml}
            </div>
        `;
    }).join("");
}

function actualizarCampoItemCarrito(uid, campo, valor) {
    const item = carritoOrden.find((p) => p.uid === uid);
    if (!item) return;
    item.datos[campo] = valor;

    const campos = item.campos || [];
    const puedeAmbos = campos.includes("frase") && campos.includes("imagen") && item.permitirTextoEImagen;

    if (campo === "frase" && !puedeAmbos && campos.includes("imagen")) {
        const inputImg = document.querySelector(`input[data-img-uid="${uid}"]`);
        const tieneTexto = valor.trim().length > 0;
        if (inputImg) {
            inputImg.disabled = tieneTexto;
            const wrapper = inputImg.closest(".form-group");
            if (wrapper) wrapper.classList.toggle("field-disabled", tieneTexto);
        }
    }

    actualizarEstadoCompletoItemDom(uid);
}

function subirImagenItemCarrito(event, uid) {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
        const item = carritoOrden.find((p) => p.uid === uid);
        if (!item) return;
        item.datos.imagenBase64 = e.target.result;

        const campos = item.campos || [];
        const puedeAmbos = campos.includes("frase") && campos.includes("imagen") && item.permitirTextoEImagen;
        if (!puedeAmbos && campos.includes("frase")) {
            item.datos.frase = "";
            item.datos.frasePreset = "Sin frase (solo nombre y teléfono)";
        }
        renderizarItemsCarrito();
    };
    reader.readAsDataURL(file);
}

function quitarImagenItemCarrito(uid) {
    const item = carritoOrden.find((p) => p.uid === uid);
    if (!item) return;
    item.datos.imagenBase64 = null;
    renderizarItemsCarrito();
}

function openModalWithProduct(prod) {
    productoActual = prod;
    slideActualCarrusel = 0;
    fotoVarianteTemporalCarrusel = null;
    cantidadDraft = 1;
    indiceVarianteDraft = 0;

    document.getElementById("draftQtyValue").innerText = "1";
    document.getElementById("modalTitle").innerText = prod.nombre;
    document.getElementById("modalDesc").innerText = prod.descripcion
        ? prod.descripcion
        : "Pieza personalizada mediante corte y grabado láser de alta precisión.";

    const notaImagen = document.getElementById("imageConditionNote");
    const mostrarNotaTextoImagen =
        prod.campos.includes("imagen") &&
        prod.campos.includes("frase") &&
        prod.permitirTextoEImagen;
    notaImagen.style.display = mostrarNotaTextoImagen ? "block" : "none";

    renderizarSelectoresOpcionesExtra();
    renderizarSelectorVariantes();
    actualizarCabeceraPrecioStock();

    const vInicial = getVarianteActualDraft();
    renderizarCarrusel(prod, vInicial && vInicial.imagenUrl ? vInicial.imagenUrl : null);

    actualizarIndicadoresCarrito();
    document.getElementById("productModal").style.display = "flex";
}

function closeModal() {
    document.getElementById("productModal").style.display = "none";
    productoActual = null;
    fotoVarianteTemporalCarrusel = null;
}

window.onclick = function(event) {
    const productModal = document.getElementById("productModal");
    const cartModal = document.getElementById("cartModal");
    if (event.target === productModal) {
        closeModal();
    } else if (event.target === cartModal) {
        cerrarCarrito();
    }
};

async function obtenerSiguienteNumeroOrden() {
    let maxNum = 0;
    try {
        const { data } = await _supabase
            .from("Pedidos")
            .select("orden")
            .limit(500);

        for (const row of (data || [])) {
            const texto = String(row.orden || "");
            const match = texto.match(/(\d+)$/);
            if (match) {
                const n = parseInt(match[1], 10);
                if (!Number.isNaN(n) && n > maxNum) {
                    maxNum = n;
                }
            }
        }
    } catch (_) {
        // Fallback si falla la consulta
    }
    const siguiente = String(maxNum + 1).padStart(4, "0");
    return `GVD-${siguiente}`;
}

async function realizarEncargo(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (carritoOrden.length === 0) return;

    const incompletos = carritoOrden.filter((p) => !itemEstaCompleto(p));
    if (incompletos.length > 0) {
        incompletos[0].expandido = true;
        renderizarItemsCarrito();
        alert("Completa los datos de personalización de todas las piezas en el carrito antes de encargar.");
        return;
    }

    const totalPedido = calcularTotalCarrito();
    const listaImagenes = [];

    const resumenPiezas = carritoOrden.map((p, idx) => {
        const partes = [`#${idx + 1}: ${p.productoNombre} (${p.varianteNombre})`];
        if (p.opcionesTexto) partes.push(p.opcionesTexto);
        if (p.datos.nombre.trim()) partes.push(`Nombre: ${p.datos.nombre.trim()}`);
        if (p.datos.frase.trim()) partes.push(`Frase: "${p.datos.frase.trim()}"`);
        if (p.datos.telefono.trim()) partes.push(`Tel: ${p.datos.telefono.trim()}`);
        if (p.datos.imagenBase64) {
            const numFoto = listaImagenes.length + 1;
            listaImagenes.push({
                titulo: `#${idx + 1} ${p.productoNombre} (${p.varianteNombre})`,
                base64: p.datos.imagenBase64
            });
            partes.push(`Imagen #${numFoto}`);
        }
        return partes.join(" | ");
    });

    const productosUnicos = [...new Set(carritoOrden.map((p) => p.productoNombre))];
    const resumenProductos = productosUnicos.length === 1
        ? `${productosUnicos[0]} (${carritoOrden.length} pz)`
        : `${productosUnicos.join(", ")} (${carritoOrden.length} pz)`;

    const primeraImagen = listaImagenes.length > 0 ? listaImagenes[0].base64 : null;
    const numeroOrden = await obtenerSiguienteNumeroOrden();
    const precioFinalStr = formatearEnteroODecimal(totalPedido);

    const payloadBase = {
        orden: numeroOrden,
        producto: resumenProductos,
        precio: precioFinalStr,
        detalle: resumenPiezas.join(" || "),
        imagenBase64: primeraImagen,
        estado: "Pendiente"
    };

    try {
        let insertRes = await _supabase
            .from("Pedidos")
            .insert([{ ...payloadBase, imagenes_json: listaImagenes }]);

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
        const mensaje = `¡Hola Laser GVD! 👋 Mi número de orden es *${numeroOrden}* (${resumenProductos} · Total: $${precioFinalStr} MXN). Me gustaría confirmar el pago, tiempo y lugar de entrega.`;

        const url = `https://wa.me/${telefonoWhatsApp}?text=${encodeURIComponent(mensaje)}`;
        window.open(url, "_blank");

        carritoOrden = [];
        actualizarIndicadoresCarrito();
        renderizarItemsCarrito();
        cerrarCarrito();
    } catch (err) {
        console.error("Excepción:", err);
        alert("Ocurrió un error inesperado al procesar el pedido.");
    }
}

document.addEventListener("DOMContentLoaded", () => {
    cargarCatalogo();
    actualizarIndicadoresCarrito();
});