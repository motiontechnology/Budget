// ============================================================================
// CONFIGURACIÓN DE ENDPOINTS n8n (PRODUCCIÓN NEUBOX)
// ============================================================================
const API_CONFIG = {
    BASE_URL: 'https://tu-instancia-n8n.neubox.net/webhook/budget', // Reemplaza con tu URL real de n8n
    API_KEY: 'TU_TOKEN_SECRETO_AQUI' // Debe coincidir con el Header Auth en n8n
};

const HEADERS = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${API_CONFIG.API_KEY}`
};

// Catálogo respaldo en caso de que la BD aún esté vacía
let catalogoConceptosBD = [
    "FLSmidth",
    "Aplazo",
    "Nómina Quincenal",
    "Telcel / Internet",
    "Servicios (CFE, Agua)",
    "Despensa",
    "Suscripciones (Netflix, Spotify)",
    "Fondo de Emergencia",
    "Gasolina / Transporte",
    "Inversión / Cetes"
];

let transacciones = [];
const formatoMoneda = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });

// ============================================================================
// INICIALIZACIÓN
// ============================================================================
document.addEventListener('DOMContentLoaded', async () => {
    cargarConceptosSelect();
    await sincronizarDesdeBD();
});

// UX: Bloquear Tipo si es Ahorro
document.getElementById('estatus').addEventListener('change', function (e) {
    const tipoSelect = document.getElementById('tipo');
    if (e.target.value === 'AHORRO') {
        tipoSelect.value = 'Ingreso';
        tipoSelect.disabled = true;
        tipoSelect.classList.add('opacity-50', 'cursor-not-allowed');
    } else {
        tipoSelect.disabled = false;
        tipoSelect.classList.remove('opacity-50', 'cursor-not-allowed');
    }
});

function cargarConceptosSelect() {
    const select = document.getElementById('nombre');
    select.innerHTML = '<option value="" disabled selected>Selecciona un concepto...</option>';
    catalogoConceptosBD.forEach(concepto => {
        const option = document.createElement('option');
        option.value = concepto;
        option.textContent = concepto;
        select.appendChild(option);
    });
}

// ============================================================================
// COMUNICACIÓN CON n8n -> MySQL (CRUD)
// ============================================================================

// 1. READ: Obtener transacciones del mes en curso y fechas de nómina
async function sincronizarDesdeBD() {
    const mesActual = new Date().toISOString().slice(0, 7); // Formato YYYY-MM
    try {
        const res = await fetch(`${API_CONFIG.BASE_URL}/transactions?month=${mesActual}`, {
            method: 'GET',
            headers: HEADERS
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        
        const data = await res.json();
        
        // Mapeo de filas de MySQL a la estructura del frontend
        transacciones = (data.transactions || []).map(row => ({
            id: Number(row.id),
            nombre: row.nombre,
            estatus: row.estatus,
            fecha_de_pago: row.fecha_de_pago.split('T')[0],
            monto_mensual: parseFloat(row.monto_mensual),
            monto_quincenal: parseFloat(row.monto_mensual) / 2,
            monto_semanal: parseFloat(row.monto_mensual) / 4,
            // Si ya está PAGADO, el monto restante por pagar de ese ítem es 0
            restante: row.estatus === 'PAGADO' ? 0 : parseFloat(row.monto_mensual),
            balance: row.tipo === 'Ingreso' ? 'POSITIVO' : 'NEGATIVO',
            assigned_period: row.assigned_period || ''
        }));

        // Si n8n devuelve las fechas de nómina de payroll_dates, poblamos el selector
        if (data.payroll_dates && data.payroll_dates.length > 0) {
            const periodSelect = document.getElementById('assigned_period');
            if (periodSelect) {
                periodSelect.innerHTML = data.payroll_dates.map(p => 
                    `<option value="${p.label} (${p.pay_date.split('T')[0]})">${p.label} - ${p.pay_date.split('T')[0]}</option>`
                ).join('') + '<option value="Ingreso Extra">Ingreso Extra / Libre</option>';
            }
        }

        renderizarTabla();
    } catch (err) {
        console.error('Error sincronizando con n8n:', err);
        renderizarTabla();
    }
}

// 2. CREATE: Insertar nueva transacción
document.getElementById('presupuestoForm').addEventListener('submit', async function (e) {
    e.preventDefault();

    const btnSubmit = this.querySelector('button[type="submit"]');
    const textoOriginal = btnSubmit.textContent;
    btnSubmit.disabled = true;
    btnSubmit.textContent = 'Guardando...';

    const montoMensual = parseFloat(document.getElementById('monto_mensual').value);
    const estatusVal = document.getElementById('estatus').value;
    const tipo = estatusVal === 'AHORRO' ? 'Ingreso' : document.getElementById('tipo').value;
    const periodEl = document.getElementById('assigned_period');

    const payload = {
        nombre: document.getElementById('nombre').value,
        estatus: estatusVal,
        fecha_de_pago: document.getElementById('fecha_de_pago').value,
        monto_mensual: montoMensual,
        tipo: tipo,
        assigned_period: periodEl ? periodEl.value : null
    };

    try {
        const res = await fetch(`${API_CONFIG.BASE_URL}/transactions`, {
            method: 'POST',
            headers: HEADERS,
            body: JSON.stringify(payload)
        });
        if (!res.ok) throw new Error('Error al guardar en MySQL');

        await sincronizarDesdeBD();

        this.reset();
        const tipoSelect = document.getElementById('tipo');
        tipoSelect.disabled = false;
        tipoSelect.classList.remove('opacity-50', 'cursor-not-allowed');
    } catch (err) {
        alert('No se pudo guardar en la base de datos. Revisa la conexión con n8n.');
        console.error(err);
    } finally {
        btnSubmit.disabled = false;
        btnSubmit.textContent = textoOriginal;
    }
});

// 3. UPDATE: Marcar un gasto PENDIENTE como PAGADO con 1 clic
window.marcarComoPagado = async function (id) {
    try {
        const res = await fetch(`${API_CONFIG.BASE_URL}/transactions/pay`, {
            method: 'PATCH',
            headers: HEADERS,
            body: JSON.stringify({ id, estatus: 'PAGADO' })
        });
        if (!res.ok) throw new Error('Error al actualizar estatus');
        await sincronizarDesdeBD();
    } catch (err) {
        console.error('Error marcando como pagado:', err);
    }
};

// 4. DELETE: Eliminar registro
window.quitarTransaccion = async function (id) {
    if (!confirm('¿Eliminar este movimiento de la base de datos?')) return;
    try {
        const res = await fetch(`${API_CONFIG.BASE_URL}/transactions?id=${id}`, {
            method: 'DELETE',
            headers: HEADERS
        });
        if (!res.ok) throw new Error('Error al eliminar');
        await sincronizarDesdeBD();
    } catch (err) {
        console.error('Error eliminando registro:', err);
    }
};

// ============================================================================
// RENDERIZADO DE TABLAS Y CÁLCULOS DE FLUJO NETO
// ============================================================================
function renderizarTabla() {
    const tbody = document.getElementById('tablaBody');
    const tfoot = document.getElementById('tablaFooter');
    const tbodyAh = document.getElementById('tablaAhorroBody');
    const tfootAh = document.getElementById('tablaAhorroFooter');

    tbody.innerHTML = '';
    tbodyAh.innerHTML = '';

    let sumMensual = 0, sumQuincenal = 0, sumSemanal = 0, sumRestante = 0;
    let sumAhMensual = 0, sumAhQuincenal = 0, sumAhSemanal = 0, sumAhRestante = 0;
    let hayPrincipal = false, hayAhorro = false;

    transacciones.forEach(item => {
        const tr = document.createElement('tr');
        tr.className = "hover:bg-slate-800/50 transition-colors";

        let badgeEstatus = '';
        if (item.estatus === 'PAGADO') {
            badgeEstatus = '<span class="bg-emerald-900/40 text-emerald-400 border border-emerald-800 px-2 py-0.5 rounded text-xs font-bold tracking-wide">PAGADO</span>';
        } else if (item.estatus === 'PENDIENTE') {
            badgeEstatus = '<span class="bg-red-900/40 text-red-400 border border-red-800 px-2 py-0.5 rounded text-xs font-bold tracking-wide">PENDIENTE</span>';
        } else if (item.estatus === 'AHORRO') {
            badgeEstatus = '<span class="bg-blue-900/40 text-blue-400 border border-blue-800 px-2 py-0.5 rounded text-xs font-bold tracking-wide">AHORRO</span>';
        }

        const badgeBalance = item.balance === 'POSITIVO'
            ? '<span class="bg-slate-800 text-emerald-400 px-2 py-1 rounded-md text-xs font-bold flex items-center justify-center gap-1"><span class="w-1.5 h-1.5 rounded-full bg-emerald-400"></span> POSITIVO</span>'
            : '<span class="bg-slate-800 text-red-400 px-2 py-1 rounded-md text-xs font-bold flex items-center justify-center gap-1"><span class="w-1.5 h-1.5 rounded-full bg-red-400"></span> NEGATIVO</span>';

        const mult = item.balance === 'NEGATIVO' ? -1 : 1;
        const valorCalculado = (valor) => formatoMoneda.format(valor * mult);

        // Etiqueta pequeña si tiene periodo/quincena asignada
        const tagPeriodo = item.assigned_period 
            ? `<span class="block text-[10px] text-slate-400 font-normal">${item.assigned_period}</span>` 
            : '';

        // Botón check rápido si está PENDIENTE
        const btnPagar = item.estatus === 'PENDIENTE'
            ? `<button onclick="marcarComoPagado(${item.id})" class="text-slate-400 hover:text-emerald-400 transition-colors p-1" title="Marcar como Pagado">
                 <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M5 13l4 4L19 7"></path></svg>
               </button>`
            : '';

        const btnQuitar = `
            <button onclick="quitarTransaccion(${item.id})" class="text-slate-500 hover:text-red-400 transition-colors p-1" title="Eliminar">
                <svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"></path></svg>
            </button>`;

        tr.innerHTML = `
            <td class="px-4 py-3">${badgeEstatus}</td>
            <td class="px-4 py-3 font-medium text-slate-200">${item.nombre}${tagPeriodo}</td>
            <td class="px-4 py-3 text-slate-400">${item.fecha_de_pago}</td>
            <td class="px-4 py-3 text-right text-slate-300 font-mono text-xs">${valorCalculado(item.monto_mensual)}</td>
            <td class="px-4 py-3 text-right text-slate-300 font-mono text-xs">${valorCalculado(item.monto_quincenal)}</td>
            <td class="px-4 py-3 text-right text-slate-300 font-mono text-xs">${valorCalculado(item.monto_semanal)}</td>
            <td class="px-4 py-3 text-right text-slate-300 font-mono text-xs">${valorCalculado(item.restante)}</td>
            <td class="px-4 py-3 flex justify-center">${badgeBalance}</td>
            <td class="px-4 py-3 text-center"><div class="flex items-center justify-center gap-1">${btnPagar}${btnQuitar}</div></td>
        `;

        if (item.estatus === 'AHORRO') {
            tbodyAh.appendChild(tr);
            sumAhMensual += (item.monto_mensual * mult);
            sumAhQuincenal += (item.monto_quincenal * mult);
            sumAhSemanal += (item.monto_semanal * mult);
            sumAhRestante += (item.restante * mult);
            hayAhorro = true;
        } else {
            tbody.appendChild(tr);
            // Flujo Neto Real = Todos los ingresos del mes - Todos los gastos (pagados + pendientes)
            sumMensual += (item.monto_mensual * mult);
            sumQuincenal += (item.monto_quincenal * mult);
            sumSemanal += (item.monto_semanal * mult);
            // Restante muestra exclusivamente lo que falta por pagar/cobrar en el mes
            sumRestante += (item.restante * mult);
            hayPrincipal = true;
        }
    });

    if (!hayPrincipal) {
        tbody.innerHTML = `<tr><td colspan="9" class="text-center py-6 text-slate-500">Sin movimientos activos.</td></tr>`;
        tfoot.classList.add('hidden');
    } else {
        tfoot.classList.remove('hidden');
        document.getElementById('totalMensual').textContent = formatoMoneda.format(sumMensual);
        document.getElementById('totalMensual').className = `px-4 py-4 text-right font-mono text-sm ${sumMensual >= 0 ? 'text-emerald-400' : 'text-red-400'}`;

        document.getElementById('totalQuincenal').textContent = formatoMoneda.format(sumQuincenal);
        document.getElementById('totalQuincenal').className = `px-4 py-4 text-right font-mono text-sm ${sumQuincenal >= 0 ? 'text-emerald-400' : 'text-red-400'}`;

        document.getElementById('totalSemanal').textContent = formatoMoneda.format(sumSemanal);
        document.getElementById('totalSemanal').className = `px-4 py-4 text-right font-mono text-sm ${sumSemanal >= 0 ? 'text-emerald-400' : 'text-red-400'}`;

        document.getElementById('totalRestante').textContent = formatoMoneda.format(sumRestante);
        document.getElementById('totalRestante').className = `px-4 py-4 text-right font-mono text-sm ${sumRestante >= 0 ? 'text-emerald-400' : 'text-red-400'}`;
    }

    if (!hayAhorro) {
        tbodyAh.innerHTML = `<tr><td colspan="9" class="text-center py-6 text-slate-500">Aún no hay registros de ahorro.</td></tr>`;
        tfootAh.classList.add('hidden');
    } else {
        tfootAh.classList.remove('hidden');
        document.getElementById('totalAhMensual').textContent = formatoMoneda.format(sumAhMensual);
        document.getElementById('totalAhQuincenal').textContent = formatoMoneda.format(sumAhQuincenal);
        document.getElementById('totalAhSemanal').textContent = formatoMoneda.format(sumAhSemanal);
        document.getElementById('totalAhRestante').textContent = formatoMoneda.format(sumAhRestante);
    }
}