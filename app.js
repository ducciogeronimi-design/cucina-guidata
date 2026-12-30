{
const FILE = ['ricette/cipolle-caramellate.json', 'ricette/droga-rossa.json', 'ricette/crostini-polenta-baccala.json', 'ricette/risotto-seppie-mazzancolle.json', 'ricette/pesce-al-sale.json', 'ricette/maionese-della-casa.json', 'ricette/verdure-al-forno.json', 'ricette/trippa-alla-fiorentina.json', 'ricette/salsiccia-e-fagioli.json', 'ricette/polenta-pasticciata.json',
  'ricette/besciamella.json', 'ricette/ragu-di-carne.json', 'ricette/polenta.json', 'ricette/baccala-mantecato.json', 'ricette/brodo-di-crostacei.json'];
const COLORI = ['#e8930c', '#ef4a36', '#3b6fe0', '#8a5cf6', '#1f9d66', '#d4a50f', '#e0457b', '#9a5b34', '#0f8b8d', '#7a8b1f', '#b0894f', '#b3382c', '#c79a00', '#4f7fa8', '#c8643c'];
const CHIAVE = 'cucina-poc-v1';
const VISTE = ['ricette', 'menu', 'cucina', 'attrezzi', 'standard'];
const H = window.claude?.hot;
// Attrezzatura: id usato nelle ricette, nome, quantità predefinita.
const ATTREZZI = [
  ['forno', 'Forni', 1, 'forno'], ['fornello', 'Fuochi del piano cottura', 4, 'fuoco'], ['microonde', 'Microonde', 1, 'microonde'],
  ['friggitrice', 'Friggitrici ad aria', 0, 'friggitrice ad aria'], ['bimby', 'Bimby o robot da cucina', 0, 'Bimby o robot da cucina'], ['cuociriso', 'Cuociriso', 0, 'cuociriso'],
  ['roner', 'Roner (cottura sottovuoto)', 0, 'roner'], ['pentola-pressione', 'Pentole a pressione', 0, 'pentola a pressione'],
  ['planetaria', 'Planetarie', 0, 'planetaria'], ['minipimer', 'Minipimer', 1, 'minipimer']
];
const NOME_ATT = Object.fromEntries(ATTREZZI.map(([id, , , uno]) => [id, uno]));

let LIB = { base: [], tecniche: {} };
let S = null;            // stato salvato (solo su questo dispositivo)
let avvisi = [];         // messaggi della sessione di cucina
let wl = null, wlStato = 'spento', ac = null, chiaveAdesso = '';
const aperti = {}; // pannelli <details> aperti, da mantenere tra un aggiornamento e l'altro

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ora = ms => new Date(ms).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const durata = s => { s = Math.max(0, Math.round(s / 60)); const h = Math.floor(s / 60), m = s % 60; return h ? `${h} h${m ? ' ' + m + ' min' : ''}` : `${m} min`; };
const conta = s => { s = Math.max(0, Math.ceil(s)); if (s >= 86400) return `${Math.floor(s / 86400)} g ${Math.floor(s % 86400 / 3600)} h`; const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
const oggiISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// "" se è oggi, altrimenti "domani" o "mer 23 dic"
const giorno = ms => {
  const d = new Date(ms), o = new Date(); o.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - o) / 86400000);
  return diff === 0 ? '' : diff === 1 ? 'domani' : d.toLocaleDateString('it-IT', { weekday: 'short', day: 'numeric', month: 'short' });
};
const quando = ms => (giorno(ms) ? giorno(ms) + ' ' : '') + 'alle ' + ora(ms);
// pezzi a mezze unità (1½ cipolla, non 1,6); grammi e millilitri arrotondati in modo leggibile
const qta = (q, u) => {
  if (u === 'pz') { const n = Math.max(0.5, Math.round(q * 2) / 2), int = Math.floor(n); return `${n % 1 ? (int ? int : '') + '½' : n} ${esc(u)}`; }
  const n = q >= 100 ? Math.round(q / 5) * 5 : q >= 10 ? Math.round(q) : Math.round(q * 10) / 10; return `${String(n).replace('.', ',')} ${esc(u)}`;
};

function vuoto() { return { v: 1, sel: {}, menu: [], menuAttivo: null, sottoMenu: 'piano', attrezzi: {}, sessione: null, importate: [], init: false }; }
function salva() { try { localStorage.setItem(CHIAVE, JSON.stringify(S)); } catch (e) { } }
function carica() { try { const d = JSON.parse(localStorage.getItem(CHIAVE)); if (d && d.v === 1) return d; } catch (e) { } return vuoto(); }

// una ricetta importata con lo stesso id di una di base viene sostituita da quella di base
// Le modifiche personali (S.mod[id] = { note, ingredienti }) si applicano sopra la ricetta:
// valgono per spesa, piano e guida. L'originale resta intatto e si può ripristinare.
const cacheMod = new Map();
function conModifiche(r) {
  const m = S.mod?.[r.id]; if (!m) return r;
  const c = cacheMod.get(r.id);
  if (c && c.r === r && c.m === m) return c.out;
  // modifiche fatte quando una sotto-ricetta era ancora dentro questa ricetta: non valgono più
  const valide = Array.isArray(m.ingredienti) && !(r.sottoricette?.length && m.ingredienti.some(i => !r.ingredienti.some(o => o.id === i.id) && !/^mio\d+$/.test(i.id)));
  const out = { ...r, ingredienti: valide ? m.ingredienti : r.ingredienti, note: typeof m.note === 'string' ? m.note : '', modificata: valide, ...('riscaldabile' in m ? { riscaldabile: m.riscaldabile || null } : {}) };
  cacheMod.set(r.id, { r, m, out }); return out;
}
const originale = id => [...LIB.base, ...(S.importate || [])].find(r => r.id === id);
// ricette come sono scritte (con le modifiche personali), senza le sotto-ricette dentro
const grezze = () => [...LIB.base, ...(S.importate || []).filter(r => !LIB.base.some(b => b.id === r.id))].map(conModifiche);
const grezza = id => grezze().find(r => r.id === id);
// ---------- sotto-ricette ----------
// Una ricetta può usarne altre: "sottoricette": [{ id, dose, dopo?, forniti? }]. "dose" dice quante
// volte serve la sotto-ricetta così com'è scritta; "dopo" quali passaggi della ricetta vengono prima;
// "forniti" gli ingredienti che arrivano già dalla ricetta (i gusci per il brodo). Un passaggio
// della ricetta aspetta una sotto-ricetta mettendone l'id in "dopo".
// espandi() le unisce in una ricetta sola, così piano, spesa e guida vedono tutto; "prep" elenca
// le sotto-ricette e "proprie" conserva ingredienti e passaggi della sola ricetta.
const cacheEsp = new Map();
const haSotto = r => Array.isArray(r?.sottoricette) && r.sottoricette.length > 0;
function espandi(r, trova = grezza, via = []) {
  if (!haSotto(r)) return r;
  const subs = r.sottoricette.filter(x => x && x.id !== r.id && !via.includes(x.id))
    .map(ref => ({ ref, r: trova(ref.id) })).filter(x => x.r).map(x => ({ ref: x.ref, r: espandi(x.r, trova, [...via, r.id]) }));
  const c = trova === grezza && cacheEsp.get(r.id);
  if (c && c.r === r && c.subs.length === subs.length && c.subs.every((x, i) => x === subs[i].r)) return c.out;
  const ingr = [...r.ingredienti], pas = [], ultimi = {}, prep = [];
  for (const { ref, r: sub } of subs) {
    const dose = num(ref.dose, 0.01, 100, 1), pre = x => ref.id + '--' + x, forniti = new Set(ref.forniti || []);
    for (const i of sub.ingredienti) if (!forniti.has(i.id)) { const { casa, ...x } = i; ingr.push({ ...x, id: pre(i.id), q: i.q * dose, ...(casa && dose === 1 ? { casa } : {}), sotto: ref.id, nomeSotto: sub.titolo }); }
    const citati = new Set(sub.passaggi.flatMap(q => q.dopo || []));
    ultimi[ref.id] = sub.passaggi.filter(q => !citati.has(q.id)).map(q => pre(q.id));
    for (const q of sub.passaggi) pas.push({ ...q, id: pre(q.id), sotto: ref.id, nomeSotto: sub.titolo,
      dopo: q.dopo?.length ? q.dopo.map(pre) : (ref.dopo || []).filter(d => r.passaggi.some(z => z.id === d)),
      ingredienti: (q.ingredienti || []).filter(i => !forniti.has(i)).map(pre) });
    prep.push({ id: ref.id, r: sub, dose, forniti, anticipabile: ref.anticipabile || sub.anticipabile || null });
  }
  const miei = new Set(r.passaggi.map(q => q.id));
  for (const q of r.passaggi) pas.push({ ...q, dopo: (q.dopo || []).flatMap(d => ultimi[d] || (miei.has(d) ? [d] : [])) });
  const out = { ...r, ingredienti: ingr, passaggi: pas, prep, proprie: { ingredienti: r.ingredienti, passaggi: r.passaggi } };
  if (Array.isArray(r.allergeni)) out.allergeni = [...new Set([...r.allergeni, ...subs.flatMap(x => x.r.allergeni || [])])];
  if (Array.isArray(r.diete)) out.diete = r.diete.filter(d => !DIETE.includes(d) || subs.every(x => dieteDi(x.r).has(d)));
  if (trova === grezza) cacheEsp.set(r.id, { r, subs: subs.map(x => x.r), out });
  return out;
}
const ricette = () => grezze().map(r => espandi(r));
const ricetta = id => { const r = grezza(id); return r && espandi(r); };
// ricette che usano questa come sotto-ricetta
const usataIn = id => grezze().filter(r => haSotto(r) && r.sottoricette.some(x => x.id === id));
// segna come fatta prima tutta una sotto-ricetta
const chiaveSotto = (rid, sid) => `${rid}:${sid}--*`;
// Se un passaggio è già stato fatto, lo sono anche quelli che vengono prima.
function chiudiEsclusi(sel, chiavi) {
  const out = new Set();
  for (const { r } of sel) {
    const per = Object.fromEntries(r.passaggi.map(q => [q.id, q])), st = [];
    for (const q of r.passaggi) if (chiavi.has(r.id + ':' + q.id) || (q.sotto && chiavi.has(chiaveSotto(r.id, q.sotto)))) st.push(q.id);
    while (st.length) { const id = st.pop(), k = r.id + ':' + id; if (out.has(k) || !per[id]) continue; out.add(k); st.push(...(per[id].dopo || [])); }
  }
  return out;
}
// Ricetta da copiare: com'è scritta, senza note personali; se usa sotto-ricette, le porta con sé.
function daCopiare(id) {
  const pulita = r => { const { note, modificata, ...x } = r; return x; };
  const tutte = [], metti = i => { const r = grezza(i); if (!r || tutte.some(x => x.id === i)) return; tutte.push(pulita(r)); (r.sottoricette || []).forEach(x => metti(x.id)); };
  metti(id); return tutte.length > 1 ? { ricette: tutte } : tutte[0];
}
// "Besciamella per Polenta pasticciata", con il rimando alla sotto-ricetta
const doveTesto = (p, r) => p.nomeSotto ? `${p.nomeSotto} per ${r.titolo}` : r.titolo;
const linkPrep = (rid, sid, pers, nome) => `<button class="link inl" data-prep="${esc(sid)}" data-in="${esc(rid)}" data-pers="${+pers || ''}">${esc(nome)}</button>`;
const doveHtml = (p, r, pers) => p.nomeSotto ? `${linkPrep(r.id, p.sotto, pers, p.nomeSotto)} per ${esc(r.titolo)}` : esc(r.titolo);

const colore = id => COLORI[Math.max(0, ricette().findIndex(r => r.id === id)) % COLORI.length];
// ---------- menu ----------
// Un menu raccoglie le ricette scelte, con il suo piano, la sua spesa e la sua cottura.
const menuAtt = () => (S.menu || []).find(m => m.id === S.menuAttivo) || null;
// Portate. Il servizio raggruppa le portate in "uscite": il contorno esce con il secondo,
// "altro" (salse, extra) con la prima uscita.
const CORSI = [['antipasto', 'Antipasto', 'Antipasti'], ['primo', 'Primo', 'Primi'], ['secondo', 'Secondo', 'Secondi'], ['contorno', 'Contorno', 'Contorni'], ['dolce', 'Dolce', 'Dolci']];
const CORSI_TUTTI = [...CORSI, ['altro', 'Altro (salse, extra)', 'Altro']];
const USCITA = { antipasto: 0, altro: 0, primo: 1, secondo: 2, contorno: 2, dolce: 3 };
const corsoDi = r => { const t = (r.tag || []).map(x => String(x).toLowerCase()); return (CORSI.find(([c]) => t.includes(c)) || ['altro'])[0]; };
const corsoMenu = x => (USCITA[x.corso] != null ? x.corso : null) || corsoDi(ricetta(x.id) || {});
const PAUSA_DEF = 20;
const FRESCO = { secondo: 3, primo: 3, antipasto: 2, contorno: 1 }; // minuti tra un'uscita e la successiva, se non indicati
// Le uscite del menu, in ordine: { u, nome, corsi, ids, off (secondi dopo la prima), pausa (minuti dalla precedente) }
function servizio(M) {
  const per = {}, extra = [];
  for (const x of M.ricette) {
    if (!ricetta(x.id)) continue; const c = corsoMenu(x);
    if (c === 'altro') { extra.push(x.id); continue; } // salse ed extra non fanno un'uscita a sé
    (per[USCITA[c]] ||= { u: USCITA[c], corsi: new Set(), ids: [] }).corsi.add(c); per[USCITA[c]].ids.push(x.id);
  }
  // ordine scelto dall'utente (M.ordine, elenco di uscite); quelle non elencate vanno in fondo nell'ordine classico
  const ord = Array.isArray(M.ordine) ? M.ordine : [], pos = u => ord.includes(u) ? ord.indexOf(u) : 100 + u;
  const usc = Object.values(per).sort((a, b) => pos(a.u) - pos(b.u));
  // salse ed extra vanno con la prima portata servita (si possono trascinare altrove)
  if (extra.length) { if (usc.length) usc[0].ids.push(...extra); else usc.push({ u: 0, corsi: new Set(['altro']), ids: extra }); }
  let off = 0;
  usc.forEach((g, i) => {
    const vere = CORSI.filter(([c]) => g.corsi.has(c)).map(([, uno]) => uno);
    g.nome = vere.length ? vere.map((v, j) => j ? v.toLowerCase() : v).join(' e ') : 'In tavola';
    g.pausa = i ? Math.min(180, Math.max(0, +(M.pause?.[g.u] ?? PAUSA_DEF))) : 0;
    off += g.pausa * 60; g.off = off;
  });
  return usc;
}
const scelteMenu = M => { const usc = servizio(M); return M.ricette.map(x => ({ r: ricetta(x.id), porzioni: x.porzioni, corso: corsoMenu(x), fresco: FRESCO[corsoMenu(x)] || 0, off: usc.find(g => g.ids.includes(x.id))?.off || 0 })).filter(x => x.r); };
const dataLunga = iso => { const [y, mo, d] = iso.split('-').map(Number); return new Date(y, mo - 1, d).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' }); };
const descMenu = m => (m.usaEGetta ? 'usa e getta' : m.data ? `${dataLunga(m.data)} alle ${m.ora || '20:00'}` : 'senza data') + ` · ${m.ricette.length} ${m.ricette.length === 1 ? 'piatto' : 'piatti'}`;
function nuovoMenu({ nome, data, ora: oraM, usaEGetta, ricette: rs }) {
  const adesso = new Date();
  const m = {
    id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    nome: (nome || '').trim().slice(0, 60) || (usaEGetta ? `Usa e getta · ${adesso.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })} ${ora(adesso)}` : data ? `Menu di ${dataLunga(data)}` : 'Nuovo menu'),
    data: usaEGetta ? '' : (data || ''), ora: oraM || '20:00', usaEGetta: !!usaEGetta,
    modo: !usaEGetta && data ? 'target' : 'ora', ricette: rs, anticipo: {}, spesaOk: {}, creato: Date.now()
  };
  S.menu.push(m); S.menuAttivo = m.id;
  return m;
}
const ing = (r, id) => r.ingredienti.find(i => i.id === id);
// Diete dichiarate nella ricetta: vegano vale anche come vegetariano, vegetariano come pescetariano.
const DIETE = ['vegano', 'vegetariano', 'pescetariano'];
const dieteDi = r => {
  const d = new Set((Array.isArray(r.diete) ? r.diete : []).filter(x => DIETE.includes(x)));
  if (d.has('vegano')) d.add('vegetariano');
  if (d.has('vegetariano')) d.add('pescetariano');
  return d;
};
// I 14 allergeni da dichiarare per legge (Reg. UE 1169/2011). Si dichiarano a mano nella ricetta.
const ALLERGENI = [['glutine', 'glutine'], ['latte', 'latte e lattosio'], ['uova', 'uova'], ['pesce', 'pesce'], ['crostacei', 'crostacei'], ['molluschi', 'molluschi'],
  ['frutta a guscio', 'frutta a guscio'], ['arachidi', 'arachidi'], ['soia', 'soia'], ['sedano', 'sedano'], ['senape', 'senape'], ['sesamo', 'sesamo'], ['solfiti', 'solfiti'], ['lupini', 'lupini']];
const ALL_ID = ALLERGENI.map(([a]) => a);
// null se la ricetta non dichiara gli allergeni (le vecchie ricette importate)
const allergeniDi = r => Array.isArray(r.allergeni) ? new Set(r.allergeni) : null;
// true solo se sappiamo che l'allergene non c'è; per il glutine vale anche il vecchio "senza glutine"
const senza = (r, a) => { const s = allergeniDi(r); return s ? !s.has(a) : a === 'glutine' && Array.isArray(r.diete) && r.diete.includes('senza glutine'); };
const durataRicetta = r => { const l = Plan.passi([{ r }]); const o = Plan.pianifica(l, { t0: 0 }); return Math.max(0, ...Object.values(o).map(q => q.e)); };
const TEMPI = [30, 60, 90];
const MOSTRA = [['speciali', 'Speciali'], ['allergeni', 'Allergeni'], ['attrezzi', 'Attrezzi'], ['calorie', 'Calorie']];
// calorie per porzione dichiarate nella ricetta (stima); null se mancano
const kcalDi = r => typeof r.kcal === 'number' && r.kcal > 0 && r.kcal < 10000 ? Math.round(r.kcal) : null;
const PORTATE_F = [['antipasto', 'Antipasti'], ['primo', 'Primi'], ['secondo', 'Secondi'], ['contorno', 'Contorni'], ['dolce', 'Dolci'], ['altro', 'Basi e salse']];
// filtri: { diete: [...], allergeni: [...] da escludere, tempo: minuti o 0, portate: [...] }
const filtri = () => { const f = S.filtri || {}; return { diete: Array.isArray(f.diete) ? f.diete : [], allergeni: Array.isArray(f.allergeni) ? f.allergeni : [], tempo: TEMPI.includes(f.tempo) ? f.tempo : 0, portate: Array.isArray(f.portate) ? f.portate : [] }; };
const nFiltri = f => f.diete.length + f.allergeni.length + (f.tempo ? 1 : 0) + f.portate.length;
const passaFiltri = r => {
  const f = filtri();
  return f.diete.every(d => dieteDi(r).has(d)) && f.allergeni.every(a => senza(r, a))
    && (!f.tempo || durataRicetta(r) <= f.tempo * 60) && (!f.portate.length || f.portate.includes(corsoDi(r)));
};

// ---------- validazione dello standard ----------
function valida(r, trova = grezza) {
  const err = [];
  if (!r || typeof r !== 'object') return ['Non è un oggetto JSON.'];
  if (!/^ricetta-guidata\/0\./.test(r.standard || '')) err.push('Manca "standard": "ricetta-guidata/0.3".');
  for (const c of ['id', 'titolo']) if (typeof r[c] !== 'string' || !r[c]) err.push(`Manca il campo "${c}".`);
  if (typeof r.porzioni !== 'number' || !(r.porzioni > 0)) err.push('"porzioni" deve essere un numero maggiore di zero.');
  if (!Array.isArray(r.ingredienti)) err.push('Manca l\'elenco "ingredienti".');
  if (r.diete != null && !(Array.isArray(r.diete) && r.diete.every(d => DIETE.includes(d) || d === 'senza glutine'))) err.push(`"diete" deve essere un elenco con questi valori: ${DIETE.join(', ')}.`);
  if (r.riscaldabile != null && !riscDi(r)) err.push('"riscaldabile" deve indicare "risorsa" (forno, fornello o microonde) e "durata" in secondi.');
  if (r.kcal != null && !(typeof r.kcal === 'number' && r.kcal > 0 && r.kcal < 10000)) err.push('"kcal" deve essere un numero: le calorie stimate per porzione.');
  if (r.allergeni != null && !(Array.isArray(r.allergeni) && r.allergeni.every(a => ALL_ID.includes(a)))) err.push(`"allergeni" deve essere un elenco con questi valori: ${ALL_ID.join(', ')}.`);
  if (!Array.isArray(r.passaggi) || !r.passaggi.length) { err.push('Manca l\'elenco "passaggi".'); return err; }
  const ids = new Set(r.passaggi.map(p => p.id));
  if (r.sottoricette != null && !Array.isArray(r.sottoricette)) err.push('"sottoricette" deve essere un elenco.');
  const sotto = new Set();
  for (const x of Array.isArray(r.sottoricette) ? r.sottoricette : []) {
    const n = `Sotto-ricetta "${x?.id || '?'}"`, sub = x?.id && trova(x.id);
    if (!sub) { err.push(`${n}: non è tra le ricette. Importala insieme a questa.`); continue; }
    const gira = (y, via) => y.id === r.id || (y.sottoricette || []).some(z => !via.includes(z.id) && trova(z.id) && gira(trova(z.id), [...via, z.id]));
    if (gira(sub, [sub.id])) err.push(`${n}: le due ricette si richiamano a vicenda.`);
    if (ids.has(x.id)) err.push(`${n}: un passaggio ha lo stesso id.`);
    if (x.dose != null && !(typeof x.dose === 'number' && x.dose > 0)) err.push(`${n}: "dose" deve essere un numero maggiore di zero.`);
    for (const d of x.dopo || []) if (!ids.has(d)) err.push(`${n}: dipende da "${d}", che non esiste.`);
    sotto.add(x.id);
  }
  const ingIds = new Set((r.ingredienti || []).map(i => i.id));
  for (const p of r.passaggi) {
    const n = `Passaggio "${p.id || '?'}"`;
    if (!p.id || !p.titolo) err.push(`${n}: servono "id" e "titolo".`);
    if (!['attivo', 'passivo'].includes(p.tipo)) err.push(`${n}: "tipo" deve essere "attivo" o "passivo".`);
    if (typeof p.durata !== 'number' || !(p.durata > 0)) err.push(`${n}: "durata" in secondi è obbligatoria.`);
    for (const d of p.dopo || []) if (!ids.has(d) && !sotto.has(d)) err.push(`${n}: dipende da "${d}", che non esiste.`);
    for (const i of p.ingredienti || []) if (!ingIds.has(i)) err.push(`${n}: usa l'ingrediente "${i}", che non è nell'elenco.`);
    if (p.tecnica != null && !(typeof p.tecnica === 'string' || (Array.isArray(p.tecnica) && p.tecnica.every(t => typeof t === 'string')))) err.push(`${n}: "tecnica" deve essere un id o un elenco di id.`);
    if (p.risorsa && !NOME_ATT[p.risorsa]) err.push(`${n}: la risorsa "${p.risorsa}" non è tra gli attrezzi previsti (${Object.keys(NOME_ATT).join(', ')}).`);
    if (p.attrezzi && !Array.isArray(p.attrezzi)) err.push(`${n}: "attrezzi" deve essere un elenco.`);
    for (const a of Array.isArray(p.attrezzi) ? p.attrezzi : []) if (!NOME_ATT[a]) err.push(`${n}: l'attrezzo "${a}" non è tra quelli previsti.`);
  }
  return err;
}

// ---------- attrezzatura ----------
function applicaAttrezzi() {
  S.attrezzi ||= {};
  for (const [id, , def] of ATTREZZI) if (typeof S.attrezzi[id] !== 'number') S.attrezzi[id] = def;
  Object.assign(Plan.CAP, S.attrezzi);
}
const serveA = r => [...new Set(r.passaggi.flatMap(p => [p.risorsa, ...(Array.isArray(p.attrezzi) ? p.attrezzi : [])]).filter(a => a && NOME_ATT[a]))];
// { attrezzo: [titoli delle ricette che lo usano] } per gli attrezzi che non hai
function mancanti(sel) {
  const m = {};
  for (const { r } of sel) for (const a of serveA(r)) if (!S.attrezzi[a]) (m[a] ||= []).push(r.titolo);
  return m;
}

// ---------- piano ----------
function pianoPer(sel, esclusi) {
  const lista = Plan.passi(sel, esclusi);
  const out = Plan.giustoInTempo(lista, Plan.allinea(lista, Plan.migliore(lista, { t0: 0 })));
  return { lista, out, L: Plan.primaPortata(lista, out), M: Math.max(0, ...Object.values(out).map(o => o.e)) };
}
// Esegue fn con un'attrezzatura diversa, poi rimette quella vera.
function conCap(over, fn) {
  const old = { ...Plan.CAP }; Object.assign(Plan.CAP, over);
  try { return fn(); } finally { for (const k of Object.keys(Plan.CAP)) delete Plan.CAP[k]; Object.assign(Plan.CAP, old); }
}
// Per ogni attrezzo: le "corsie" (forno 1, forno 2...) con i blocchi di utilizzo.
// Passaggi consecutivi della stessa ricetta sullo stesso attrezzo diventano un blocco solo
// (es. il forno resta acceso tra preriscaldamento e cottura).
function corsie(lista, out) {
  const per = {};
  const metti = (l, x, s, e) => {
    const b = l.blocchi[l.blocchi.length - 1];
    if (b && b.rid === x.r.id && s - b.e <= 1200) { b.e = Math.max(b.e, e); b.passi.push(x.p.titolo); b.temp ||= x.p.temperatura || null; }
    else l.blocchi.push({ s, e, rid: x.r.id, passi: [x.p.titolo], temp: x.p.temperatura || null, tipo: x.tipo });
    l.fine = Math.max(l.fine, e);
  };
  const ord = lista.slice().sort((a, b) => out[a.k].s - out[b.k].s);
  for (const x of ord) {
    const o = out[x.k];
    if (x.res) {
      const ls = per[x.res] ||= [];
      let l = ls.find(c => c.fine <= o.s + 0.5 && c.blocchi[c.blocchi.length - 1].rid === x.r.id) || ls.find(c => c.fine <= o.s + 0.5);
      if (!l) { l = { fine: -Infinity, blocchi: [] }; ls.push(l); }
      metti(l, x, o.s, o.e);
    }
    for (const a of Array.isArray(x.p.attrezzi) ? x.p.attrezzi : []) if (NOME_ATT[a]) metti((per[a] ||= [{ fine: -Infinity, blocchi: [], mano: true }])[0], x, o.s, o.e);
  }
  return per;
}
const unione = iv => { let t = 0, fine = -Infinity; for (const [a, b] of iv.slice().sort((x, y) => x[0] - y[0])) { if (b > fine) { t += b - Math.max(a, fine); fine = b; } } return t; };
// Cosa cambierebbe con un attrezzo in più o in meno, e con un aiuto in cucina.
function impatto(P) {
  const C = corsie(P.lista, P.out), righe = [];
  const prova = over => conCap(over, () => pianoPer(P.sel, P.esclusi).L) - P.L;
  for (const [a, ls] of Object.entries(C)) {
    const occ = unione(ls.flatMap(l => l.blocchi.map(b => [b.s, b.e])));
    if (ls[0].mano) { righe.push({ a, mano: true, occ, hai: S.attrezzi[a] || 0 }); continue; }
    const hai = S.attrezzi[a] || 0, picco = ls.length;
    const piu = prova({ [a]: Math.max(1, hai) + 1 });
    const meno = hai > 1 && picco >= hai ? prova({ [a]: hai - 1 }) : null;
    righe.push({ a, hai, picco, occ, piu, meno });
  }
  const maniOcc = unione(P.lista.map(x => [P.out[x.k].cs, P.out[x.k].ce]).filter(([a, b]) => b > a));
  const aiuto = prova({ mani: 2 });
  return { C, righe, aiuto, maniOcc };
}

function calcolaPiano(mn) {
  const sel = conRiscalda(scelteMenu(mn), id => !!mn.riscalda?.[id]);
  const esclusi = chiudiEsclusi(sel, new Set(Object.keys(mn.anticipo || {}).filter(k => mn.anticipo[k])));
  const { lista, out, M, L } = pianoPer(sel, esclusi);
  const mani = lista.reduce((a, x) => a + (out[x.k].ce - out[x.k].cs), 0);
  let inizio = Date.now(), avviso = '';
  if (mn.modo === 'target') {
    const [h, m] = (mn.ora || '20:00').split(':').map(Number);
    const [y, mo, dd] = (mn.data || oggiISO()).split('-').map(Number);
    const t = new Date(y, mo - 1, dd, h, m, 0, 0);
    inizio = t.getTime() - L * 1000;
    if (inizio < Date.now()) { avviso = `Per portare in tavola la prima portata ${quando(t.getTime())} avresti dovuto iniziare ${quando(inizio)}. Se inizi adesso va in tavola ${quando(Date.now() + L * 1000)}.`; inizio = Date.now(); }
  }
  const P = { sel, lista, out, M, L, mani, inizio, avviso, esclusi, manca: mancanti(sel) };
  P.uscite = uscite(mn, P);
  P.attese = attese(P);
  return P;
}
// Piatti pronti molto prima di andare in tavola: tra la fine dell'ultima cottura (più i
// passaggi che la seguono, come riposo e impiattamento) e l'uscita della portata.
// { r, g (secondi di anticipo), fine (fine cottura), attrezzo }
function attese(P) {
  const out = [];
  for (const { r, off } of P.sel) {
    const ps = P.lista.filter(x => x.r.id === r.id), cot = ps.filter(x => x.res && x.dopo.length).sort((a, b) => P.out[b.k].e - P.out[a.k].e)[0];
    if (!cot) continue;
    const fine = P.out[cot.k].e, dopo = ps.filter(x => P.out[x.k].s >= fine - 1).reduce((t, x) => t + x.dur, 0);
    const g = P.L + off - fine - dopo;
    if (g >= 600) out.push({ r, g, fine, attrezzo: cot.res });
  }
  return out;
}
// Per ogni uscita: quando va in tavola e, finché non esce la successiva, quanto puoi stare
// seduto a mangiare e quanto devi stare in cucina (passaggi con le mani occupate).
function uscite(mn, P) {
  const usc = servizio(mn);
  return usc.map((g, i) => {
    const s = P.L + g.off, e = i + 1 < usc.length ? P.L + usc[i + 1].off : Math.max(s + PAUSA_DEF * 60, P.M);
    const dentro = P.lista.map(x => ({ x, a: Math.max(s, P.out[x.k].cs), b: Math.min(e, P.out[x.k].ce) })).filter(y => y.b - y.a >= 30);
    const cucina = unione(dentro.map(y => [y.a, y.b]));
    return { ...g, s, e, cucina, seduto: Math.max(0, e - s - cucina), passi: dentro.sort((a, b) => a.a - b.a).map(y => y.x) };
  });
}

// ---------- piatti preparati prima e riscaldati ----------
// riscaldabile: { risorsa: forno|fornello|microonde, durata (s), temperatura? } oppure assente/null
const RISC = { forno: 'in forno', fornello: 'sul fuoco', microonde: 'nel microonde' };
const riscDi = r => { const x = r?.riscaldabile; return x && typeof x === 'object' && RISC[x.risorsa] ? { risorsa: x.risorsa, durata: Math.round(num(x.durata, 60, 3600, 600)), ...(x.risorsa === 'forno' ? { temperatura: Math.round(num(x.temperatura, 100, 250, 180)) } : {}) } : null; };
const riscTesto = x => `${RISC[x.risorsa]}${x.temperatura ? ' a ' + x.temperatura + ' °C' : ''} per ${durata(x.durata)}`;
// Al posto dei passaggi, il giorno stesso resta solo "Riscalda": la ricetta si fa prima.
function versioneRiscalda(r) {
  const x = riscDi(r); if (!x) return r;
  return { ...r, passaggi: [{ id: 'riscalda', titolo: 'Riscalda: ' + r.titolo.charAt(0).toLowerCase() + r.titolo.slice(1), tipo: 'passivo', durata: x.durata, avvio: 60,
    avvio_testo: `Rimetti ${RISC[x.risorsa]}${x.temperatura ? ' a ' + x.temperatura + ' °C' : ''} quello che hai preparato prima.`, risorsa: x.risorsa, ...(x.temperatura ? { temperatura: x.temperatura } : {}),
    testo: 'Deve essere ben caldo anche al centro.' }] };
}
const conRiscalda = (sel, flag) => sel.map(x => flag(x.r.id) && riscDi(x.r) ? { ...x, r: versioneRiscalda(x.r), prima: x.r } : x);

// ---------- sessione di cucina ----------
function sessioneLista() {
  const ses = S.sessione;
  const sel = conRiscalda(ses.ricette.map(x => ({ r: ricetta(x.id), porzioni: x.porzioni, off: x.off || 0 })).filter(x => x.r), id => ses.ricette.find(x => x.id === id)?.riscalda);
  return Plan.passi(sel, new Set(ses.anticipati));
}
function ripianifica() {
  const ses = S.sessione, now = Date.now() / 1000;
  const lista = sessioneLista(), fissi = {}, minimo = {}, daFare = [];
  for (const x of lista) {
    const st = ses.passi[x.k] ||= { stato: 'da fare', ps: Date.now() };
    if (st.stato === 'fatto') fissi[x.k] = { s: st.fine / 1000, e: st.fine / 1000, cuoco: null, res: null };
    else if (st.stato === 'in corso' && x.tipo === 'passivo') fissi[x.k] = { s: st.inizio / 1000, e: st.scade / 1000, cuoco: null, res: x.res };
    else if (st.stato === 'in corso') { const e = Math.max(now + 30, st.inizio / 1000 + x.dur); fissi[x.k] = { s: st.inizio / 1000, e, cuoco: [now, e], res: x.res }; }
    else daFare.push(x);
  }
  // Regola: un passaggio parte appena è possibile. Fanno eccezione i passaggi che vanno da soli
  // e non dipendono da nulla (es. accendere il forno): partono all'ora prevista, così il forno
  // non resta acceso a vuoto.
  // Eccezione: se un passaggio che va da solo è l'unica cosa che blocca il successivo
  // (es. hai già condito i pomodorini ma il forno non è acceso), parte subito.
  const succ = {};
  lista.forEach(y => y.dopo.forEach(d => (succ[d] ||= []).push(y)));
  const fatto = k => !ses.passi[k] || ses.passi[k].stato === 'fatto' || ses.anticipati.includes(k);
  for (const x of daFare) {
    const blocca = (succ[x.k] || []).some(y => y.dopo.length > 1 && y.dopo.every(d => d === x.k || fatto(d)));
    // le cotture dei piatti che vanno in tavola più tardi (il secondo appena sfornato) partono
    // all'ora prevista, così non sono pronte troppo presto
    minimo[x.k] = x.tipo === 'passivo' && x.off > 0 ? ses.passi[x.k].ps / 1000
      : x.tipo === 'attivo' || x.dopo.length || blocca ? ses.inizio / 1000 : ses.passi[x.k].ps / 1000;
  }
  const out = Plan.pianifica(daFare, { t0: now, fissi, minimo });
  return { lista, out, fissi, daFare };
}
// Cambio manuale dello stato di un passaggio.
function cambiaStato(k, v) {
  const ses = S.sessione, st = ses.passi[k], lista = sessioneLista(), x = lista.find(y => y.k === k);
  if (!x || !st) return;
  const now = Date.now();
  if (v === 'da fare') { st.stato = 'da fare'; delete st.inizio; delete st.scade; delete st.fine; st.cf = []; }
  else if (v === 'in corso') {
    // con le mani puoi fare una cosa sola: l'eventuale passaggio attivo in corso torna da fare
    if (x.tipo === 'attivo') for (const y of lista) if (y.tipo === 'attivo' && y.k !== k && ses.passi[y.k].stato === 'in corso') { ses.passi[y.k].stato = 'da fare'; delete ses.passi[y.k].inizio; }
    st.stato = 'in corso'; st.inizio = now; delete st.fine; st.cf = [];
    if (x.tipo === 'passivo') st.scade = now + x.dur * 1000; else delete st.scade;
  } else { st.stato = 'fatto'; st.fine = now; }
  salva(); vCucina();
}
function avviaSessione(P, M) {
  const passi = {};
  for (const x of P.lista) passi[x.k] = { stato: 'da fare', ps: P.inizio + P.out[x.k].s * 1000, pe: P.inizio + P.out[x.k].e * 1000 };
  S.sessione = { menu: M.id, avviata: Date.now(), inizio: P.inizio, fine: P.inizio + P.M * 1000, ricette: P.sel.map(x => ({ id: x.r.id, porzioni: x.porzioni, off: x.off, ...(x.prima ? { riscalda: true } : {}) })), anticipati: [...P.esclusi], passi };
  avvisi = []; salva();
  sbloccaAudio();
  location.hash = 'cucina'; mostra();
}

// ---------- suono, vibrazione, schermo acceso ----------
function sbloccaAudio() { try { ac ||= new (window.AudioContext || window.webkitAudioContext)(); ac.resume(); } catch (e) { } }
function suona(n = 3, f = 880) {
  try {
    if (!ac) return;
    for (let i = 0; i < n; i++) {
      const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * 0.35;
      o.frequency.value = f; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.start(t); o.stop(t + 0.3);
    }
  } catch (e) { }
  try { navigator.vibrate?.(n > 1 ? [300, 150, 300] : 150); } catch (e) { }
}
async function schermo(acceso) {
  if (acceso && !wl) {
    if (!('wakeLock' in navigator)) { wlStato = 'non disponibile'; return; }
    try { wl = await navigator.wakeLock.request('screen'); wlStato = 'acceso'; wl.addEventListener('release', () => { wl = null; if (wlStato === 'acceso') wlStato = 'spento'; aggiornaStatoSchermo(); }); }
    catch (e) { wlStato = 'non disponibile'; }
  } else if (!acceso && wl) { wlStato = 'spento'; try { await wl.release(); } catch (e) { } wl = null; }
  aggiornaStatoSchermo();
}
function aggiornaStatoSchermo() {
  const el = $('#wl'); if (!el) return;
  el.textContent = { acceso: 'Schermo sempre acceso', spento: 'Lo schermo può spegnersi', 'non disponibile': 'Schermo sempre acceso non disponibile qui' }[wlStato];
}

// ---------- viste ----------
function nav() {
  const v = vista();
  const ICONE = {
    ricette: '<path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5zM5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3"/>',
    menu: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
    cucina: '<path d="M3 10.5h18M5 10.5V17a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-6.5M9.5 7c0-1.2 1.2-1.8 0-3.5M14.5 7c0-1.2 1.2-1.8 0-3.5"/>',
    attrezzi: '<path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M17 21V3c-2 1.5-3 4-3 7s1 4 3 4"/>',
    standard: '<path d="M8.5 4C6.5 4 6 5 6 6.5v3c0 1.5-.8 2.5-2.5 2.5C5.2 12 6 13 6 14.5v3C6 19 6.5 20 8.5 20M15.5 4c2 0 2.5 1 2.5 2.5v3c0 1.5.8 2.5 2.5 2.5-1.7 0-2.5 1-2.5 2.5v3c0 1.5-.5 2.5-2.5 2.5"/>'
  };
  $('#tabs').innerHTML = VISTE.map(x => `<a href="#${x}" class="${x === v ? 'on' : ''}" ${x === v ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONE[x]}</svg><span>${{ ricette: 'Ricette', menu: 'Menu', cucina: 'Cucina', attrezzi: 'Attrezzi', standard: 'Standard' }[x]}</span>${x === 'cucina' && S.sessione ? '<i class="dot" aria-label="cottura in corso"></i>' : ''}</a>`).join('');
}
function vista() { const h = location.hash.slice(1); return VISTE.includes(h) ? h : (S.sessione ? 'cucina' : 'ricette'); }
function mostra() {
  nav();
  const v = vista();
  if (v !== 'cucina') schermo(false);
  chiaveAdesso = '';
  ({ ricette: vRicette, menu: vMenu, cucina: vCucina, attrezzi: vAttrezzi, standard: vStandard })[v]();
}

function badge(p) { return p.tipo === 'attivo' ? '<span class="b att">mani occupate</span>' : '<span class="b pas">va da solo</span>'; }

// Pannello filtri: gruppi di chip. Speciali e allergeni si sommano (tutti veri),
// le portate sono alternative (una qualsiasi), il tempo è uno solo.
function filtriHtml() {
  const f = filtri(), n = nFiltri(f);
  const chip = (gruppo, val, nome, on) => `<button data-fg="${gruppo}" data-fv="${esc(String(val))}" aria-pressed="${on}" class="${on ? 'on' : ''}">${esc(nome)}</button>`;
  const attivi = [
    ...f.diete.map(d => ['diete', d, d.charAt(0).toUpperCase() + d.slice(1)]),
    ...f.allergeni.map(a => ['allergeni', a, 'Senza ' + (ALLERGENI.find(x => x[0] === a)?.[1] || a)]),
    ...(f.tempo ? [['tempo', f.tempo, `Pronto in ${f.tempo} min`]] : []),
    ...f.portate.map(c => ['portate', c, PORTATE_F.find(x => x[0] === c)?.[1] || c])
  ];
  return `<details id="fpan" class="fpan" ${aperti.fpan ? 'open' : ''}>
    <summary><span>Filtri${n ? ` <i>${n}</i>` : ''}</span>${n ? '<button class="link" id="azzera">Azzera</button>' : ''}</summary>
    <div class="fgr"><h3>Speciali</h3><div class="chips">${DIETE.map(d => chip('diete', d, d.charAt(0).toUpperCase() + d.slice(1), f.diete.includes(d))).join('')}</div></div>
    <div class="fgr"><h3>Escludi allergeni</h3><div class="chips">${ALLERGENI.map(([a, nome]) => chip('allergeni', a, 'Senza ' + nome, f.allergeni.includes(a))).join('')}</div>
      <p class="meta">Gli allergeni sono dichiarati nella ricetta: controlla sempre le etichette dei prodotti che usi. Le ricette che non li dichiarano restano nascoste quando escludi un allergene.</p></div>
    <div class="fgr"><h3>Pronto in</h3><div class="chips">${TEMPI.map(t => chip('tempo', t, `${t} min`, f.tempo === t)).join('')}</div></div>
    <div class="fgr"><h3>Portata</h3><div class="chips">${PORTATE_F.map(([c, nome]) => chip('portate', c, nome, f.portate.includes(c))).join('')}</div></div>
  </details>
  ${attivi.length ? `<div class="chips attivi">${attivi.map(([g, v, nome]) => `<button data-fg="${g}" data-fv="${esc(String(v))}" class="on" aria-label="Togli il filtro ${esc(nome)}">${esc(nome)} <span aria-hidden="true">×</span></button>`).join('')}</div>` : ''}`;
}

// "Primo", oppure per una base i piatti in cui entra
const portataDi = r => { const u = corsoDi(r) === 'altro' ? usataIn(r.id) : []; return u.length ? 'Base per ' + u.map(x => x.titolo).join(', ') : corsoDi(r) === 'altro' ? 'Salsa o extra' : CORSI_TUTTI.find(x => x[0] === corsoDi(r))?.[1]; };
const contaPassi = r => { const n = (r.proprie || r).passaggi.length, m = r.prep?.length || 0; return `${m ? `${m} ${m === 1 ? 'preparazione' : 'preparazioni'} e ` : ''}${n} ${n === 1 ? 'passaggio' : 'passaggi'}`; };
// righe che portano alle sotto-ricette
const prepRighe = (r, pers) => r.prep?.length ? `<ul class="prepl">${r.prep.map(q => `<li><button data-prep="${esc(q.id)}" data-in="${esc(r.id)}" data-pers="${+pers || ''}" style="--c:${colore(q.id)}"><span><b>${esc(q.r.titolo)}</b><small>${durata(durataRicetta(q.r))} · ${contaPassi(q.r)}${q.anticipabile ? ` · anche ${esc(q.anticipabile.ore)} h prima` : ''}</small></span><i aria-hidden="true">›</i></button></li>`).join('')}</ul>` : '';
function vRicette() {
  const tot = durataRicetta;
  const tutte = ricette(), viste = tutte.filter(passaFiltri);
  const nascosteSel = Object.keys(S.sel).filter(id => !viste.some(r => r.id === id)).length;
  $('#main').innerHTML = `
  <h1>Ricette</h1>
  <p class="lead">Scegli i piatti e crea un menu: avrai il piano, la spesa e la guida in cucina.</p>
  ${filtriHtml()}
  <div class="mostra" role="group" aria-label="Cosa mostrare nelle schede"><span>Mostra</span>${MOSTRA.map(([k, n]) => `<button data-mostra="${k}" role="switch" aria-checked="${!!S.mostra?.[k]}"><i aria-hidden="true"></i>${n}</button>`).join('')}</div>
  <p class="meta">${viste.length === tutte.length ? `${tutte.length} ricette` : `${viste.length} di ${tutte.length} ricette`}${nascosteSel ? ` · ${nascosteSel} ${nascosteSel === 1 ? 'piatto selezionato è nascosto' : 'piatti selezionati sono nascosti'} dai filtri` : ''}</p>
  ${viste.length ? '' : '<p class="lead">Nessuna ricetta corrisponde a tutti i filtri scelti.</p>'}
  ${(() => { const carta = r => {
    const on = !!S.sel[r.id], al = allergeniDi(r), por = S.sel[r.id] || S.porz?.[r.id] || r.porzioni;
    const mo = S.mostra || {}, diete = [...DIETE.filter(d => dieteDi(r).has(d)).slice(0, 1), ...(senza(r, 'glutine') ? ['senza glutine'] : [])], att = serveA(r);
    return `
    <article class="card ${on ? 'sel' : ''}" style="--c:${colore(r.id)}" data-card="${esc(r.id)}">
      <div class="hd"><div class="tt"><h2>${esc(r.titolo)}</h2>
        <p class="meta">${esc(portataDi(r))}${r.modificata ? ' · ingredienti modificati' : ''}${r.note ? ' · con note' : ''}</p></div>
      <button class="chk" data-selb="${esc(r.id)}" role="checkbox" aria-checked="${on}" aria-label="Seleziona ${esc(r.titolo)}">✓</button></div>
      ${r.descrizione ? `<p class="desc">${esc(r.descrizione)}</p>` : ''}
      ${mo.speciali || mo.allergeni || mo.attrezzi || mo.calorie ? `<dl class="info">
        ${mo.speciali ? `<dt>Speciali</dt><dd>${diete.length ? diete.map(esc).join(', ') : '—'}</dd>` : ''}
        ${mo.allergeni ? `<dt>Allergeni</dt><dd>${al ? (al.size ? ALLERGENI.filter(([a]) => al.has(a)).map(([, n]) => esc(n)).join(', ') : 'nessuno') : 'non indicati'}</dd>` : ''}
        ${mo.calorie ? `<dt>Calorie</dt><dd>${kcalDi(r) ? `circa ${kcalDi(r)} kcal a porzione` : 'non indicate'}</dd>` : ''}
        ${mo.attrezzi ? `<dt>Attrezzi</dt><dd>${att.length ? att.map(a => S.attrezzi[a] ? esc(NOME_ATT[a]) : `<span class="miss">${esc(NOME_ATT[a])} (non ce l'hai)</span>`).join(', ') : '—'}</dd>` : ''}
      </dl>` : ''}
      ${on ? `<div class="cf"><span>Porzioni</span><div class="por"><button data-por="${esc(r.id)}" data-d="-1" aria-label="Meno porzioni">−</button><b>${por}</b><button data-por="${esc(r.id)}" data-d="1" aria-label="Più porzioni">+</button></div></div>` : ''}
      <details id="pd-${esc(r.id)}" ${aperti['pd-' + r.id] ? 'open' : ''}><summary><span>${contaPassi(r)}</span><span>${durata(tot(r))}</span></summary>
        ${prepRighe(r, por)}
        <ol>${(r.proprie || r).passaggi.map(p => `<li>${esc(p.titolo)} · ${durata(p.durata)} ${badge(p)}${p.anticipabile ? ' <span class="b ant">anticipabile</span>' : ''}${tecnicheDi(p, r).map(t => tecnicaHtml(t, false, true)).join('')}</li>`).join('')}</ol>
        ${S.importate.some(x => x.id === r.id) && !usataIn(r.id).length ? `<button class="link" data-rim="${esc(r.id)}">Rimuovi questa ricetta</button>` : ''}
      </details>
    </article>`; };
    // prima i piatti, poi le preparazioni di base e le salse
    const piatti = viste.filter(r => corsoDi(r) !== 'altro'), basi = viste.filter(r => corsoDi(r) === 'altro');
    return `${piatti.length ? `<div class="grid">${piatti.map(carta).join('')}</div>` : ''}
    ${basi.length ? `<h2>Basi e salse</h2><p class="lead">Preparazioni da usare da sole o dentro altre ricette. Se ne cambi una, cambia in tutti i piatti che la usano.</p><div class="grid">${basi.map(carta).join('')}</div>` : ''}`; })()}
  ${importaHtml()}
  ${barraSelezione()}`;
}
let creaAperto = false, menuDaEliminare = null;
function barraSelezione() {
  const n = Object.keys(S.sel).length, MA = menuAtt();
  if (!n) return '';
  return `<div class="selbar"><div class="in">
    <div class="sbtop"><b>${n} ${n === 1 ? 'piatto' : 'piatti'}</b>${creaAperto ? '' : `<button class="pri" id="apriCrea">Crea menu</button>`}${MA && !creaAperto ? ` <button id="aggiungiMenu" title="Aggiungi a «${esc(MA.nome)}»">Aggiungi</button>` : ''}</div>
    ${creaAperto ? `<div class="form">
      <label>Nome del menu <input id="nNome" placeholder="es. Cena di sabato" maxlength="60" autocomplete="off"></label>
      <div class="when"><label>Giorno <input type="date" id="nData" min="${oggiISO()}"></label><label>Ora <input type="time" id="nOra" value="20:00"></label></div>
      <label class="tog"><input type="checkbox" id="nUeg"> Usa e getta: senza nome né data, si cancella quando chiudi la cottura</label>
      <div class="sbtop"><button class="pri" id="creaMenu">Crea</button><button id="annullaCrea">Annulla</button></div>
    </div>` : ''}
  </div></div>`;
}

// Il servizio: quando esce ogni portata, la pausa prima della successiva e se puoi sederti.
// Le portate si riordinano trascinando la maniglia (o con le frecce); la pausa si cambia a
// passi di 5 minuti con − e +, con la rotella o trascinando il numero in su e in giù.
function servizioHtml(P) {
  if (!P.uscite.length) return '';
  const riga = (u, i) => {
    const t = ora(P.inizio + u.s * 1000), fin = u.e - u.s, tutto = u.cucina < 60, mai = u.seduto < 60;
    const cosa = u.passi.map(x => x.p.titolo);
    const stato = mai ? `<b class="no">Resti in cucina</b>: ${esc(cosa.join(', '))}.`
      : tutto ? `<b class="si">Puoi sederti</b> per ${durata(fin)}.`
      : `<b class="si">Seduto ${durata(u.seduto)}</b>, <b class="no">in cucina ${durata(u.cucina)}</b>: ${esc(cosa.join(', '))}.`;
    return `${i ? pausaHtml(u, P.uscite[i - 1]) : ''}
    <li class="usc" data-u="${u.u}"><time>${t}</time><span><b>${esc(u.nome)}</b> in tavola<small>${u.ids.map(id => esc(ricetta(id)?.titolo)).join(', ')}</small><span class="sed">${stato}</span></span></li>`;
  };
  return `<h2>Il servizio</h2>
  <p class="lead">Ogni piatto è pronto quando esce la sua portata. L'ordine delle portate si cambia trascinando ⠿ nell'elenco dei piatti in cima alla pagina; le pause anche qui.</p>
  <ol class="serv">${P.uscite.map(riga).join('')}</ol>`;
}
// sposta l'uscita u nella posizione i (tra le uscite presenti) e salva il nuovo ordine
function spostaUscita(M, u, i) {
  const ord = servizio(M).map(g => g.u).filter(x => x !== u);
  ord.splice(Math.max(0, Math.min(i, ord.length)), 0, u);
  M.ordine = ord; salva(); vMenu();
}
function cambiaPausa(M, u, v) {
  M.pause = { ...(M.pause || {}), [u]: Math.min(180, Math.max(0, Math.round(v / 5) * 5)) }; salva(); vMenu();
}
const pausaDi = (M, u) => +(M.pause?.[u] ?? PAUSA_DEF);

function pianoHtml(mn, P) {
  if (!P.sel.length) return '<p class="lead">Questo menu non ha piatti: aggiungili dalla scheda <a href="#ricette">Ricette</a>.</p>';
  // si può fare prima: le sotto-ricette intere e i singoli passaggi anticipabili
  const ant = P.sel.flatMap(({ r, porzioni, prima }) => [
    ...(prima ? [] : r.prep || []).filter(q => q.anticipabile).map(q => ({ r, porzioni, prep: q, a: q.anticipabile, k: chiaveSotto(r.id, q.id), fatta: r.passaggi.every(p => p.sotto !== q.id || P.esclusi.has(r.id + ':' + p.id)) })),
    ...r.passaggi.filter(p => p.anticipabile && !(r.prep || []).some(q => q.id === p.sotto && q.anticipabile)).map(p => ({ r, porzioni, p, a: p.anticipabile, k: r.id + ':' + p.id, fatta: P.esclusi.has(r.id + ':' + p.id) }))
  ]);
  const porz = Object.fromEntries(P.sel.map(x => [x.r.id, x.porzioni]));
  const righe = P.lista.map(x => ({ x, o: P.out[x.k] })).sort((a, b) => a.o.s - b.o.s);
  const M = P.M || 1, pc = v => (v / M * 100).toFixed(2) + '%';
  const passo = Math.max(300, Math.ceil(M / 4 / 300) * 300);
  const tacche = []; for (let t = 0; t <= M; t += passo) tacche.push(t);
  const I = impatto(P);
  const Maiusc = t => t.charAt(0).toUpperCase() + t.slice(1);
  const nomeCorsia = (a, i, n) => Maiusc(NOME_ATT[a]) + (n > 1 ? ' ' + (i + 1) : '');
  const blocchiBar = (a, l) => l.blocchi.map(b => `<span class="bar ${b.tipo === 'passivo' ? 'pas' : ''}" style="left:${pc(b.s)};width:${pc(Math.max(b.e - b.s, M / 200))};--c:${colore(b.rid)}" title="${esc(ricetta(b.rid)?.titolo)}: ${esc(b.passi.join(', '))} (${durata(b.e - b.s)})"></span>`).join('');
  // frase principale: cosa ti farebbe finire prima
  const cand = [...I.righe.filter(r => !r.mano).map(r => ({ nome: r.a === 'fornello' ? 'il numero di fuochi' : 'il ' + NOME_ATT[r.a], d: r.piu, cosa: r.hai ? `con un ${NOME_ATT[r.a]} in più` : `con un secondo ${NOME_ATT[r.a]}` })), { nome: 'le tue mani', d: I.aiuto, cosa: 'con una persona che ti aiuta' }].sort((a, b) => a.d - b.d);
  const collo = cand[0] && cand[0].d <= -60 ? cand[0] : null;
  const rigaAtt = r => {
    const n = (ATTREZZI.find(x => x[0] === r.a)?.[1] || NOME_ATT[r.a]).replace(/ \(.*\)/, ''), perc = Math.round(r.occ / M * 100);
    const note = [];
    if (r.mano) note.push(r.hai ? `Ti serve per ${durata(r.occ)} durante i passaggi a mano.` : `<span class="miss">Non ce l'hai.</span> Ti serve per ${durata(r.occ)}.`);
    else {
      note.push(r.hai ? `Ne hai ${r.hai}, ne usi fino a ${r.picco} insieme.` : `<span class="miss">Non ce l'hai:</span> il piano ne conta uno.`);
      if (r.hai > r.picco) note.push(`Te ne avanza${r.hai - r.picco > 1 ? 'no' : ''} ${r.hai - r.picco}.`);
      note.push(r.piu <= -60 ? `<b>Con uno in più: pronto ${durata(-r.piu)} prima.</b>` : 'Uno in più non cambia nulla.');
      if (r.meno != null) note.push(r.meno >= 60 ? `Con uno in meno: ${durata(r.meno)} in più.` : 'Anche con uno in meno finiresti alla stessa ora.');
    }
    return `<li><div class="ih"><b>${esc(n)}</b><span>occupato ${durata(r.occ)} su ${durata(M)}</span></div><div class="occ"><i style="width:${perc}%"></i></div><p>${note.join(' ')}</p></li>`;
  };
  const barra = (x, o, cuoco) => {
    const s = cuoco ? o.cs : o.s, e = cuoco ? o.ce : o.e;
    if (e - s < 1) return '';
    return `<span class="bar ${x.tipo === 'passivo' && !cuoco ? 'pas' : ''}" style="left:${pc(s)};width:${pc(e - s)};--c:${colore(x.r.id)}" title="${esc(x.r.titolo)}: ${esc(x.p.titolo)} (${durata(e - s)})"></span>`;
  };
  return `
  <h2 class="pronto">${P.uscite.length > 1 ? 'Prima portata in tavola' : 'In tavola'} ${quando(P.inizio + P.L * 1000)}</h2>
  <div class="opts">
    <label class="tog"><input type="radio" name="modo" value="ora" ${mn.modo !== 'target' ? 'checked' : ''}> Inizio adesso</label>
    <label class="tog"><input type="radio" name="modo" value="target" ${mn.modo === 'target' ? 'checked' : ''}> Prima portata in tavola il</label>
    <span class="when"><input type="date" id="targetData" value="${esc(mn.data || oggiISO())}" min="${oggiISO()}" ${mn.modo === 'target' ? '' : 'disabled'} aria-label="Giorno in cui vuoi essere pronto">
    <input type="time" id="target" value="${esc(mn.ora || '20:00')}" ${mn.modo === 'target' ? '' : 'disabled'} aria-label="Ora in cui vuoi essere pronto"></span>
  </div>
  ${P.avviso ? `<p class="warn">${esc(P.avviso)}</p>` : ''}
  ${P.attese.map(a => `<p class="warn"><b>${esc(a.r.titolo)}</b> finisce di cuocere alle ${ora(P.inizio + a.fine * 1000)}, ${durata(a.g)} prima del necessario: a quell'ora le tue mani o l'attrezzo (${esc(NOME_ATT[a.attrezzo] || a.attrezzo)}) servono a un altro piatto. Con un attrezzo in più, o spostando un piatto in un'altra portata, uscirebbe appena fatto.</p>`).join('')}
  ${Object.keys(P.manca).length ? `<p class="warn">Per questo menu ti manca: ${Object.entries(P.manca).map(([a, rs]) => `<b>${esc(NOME_ATT[a])}</b> (${rs.map(esc).join(', ')})`).join('; ')}. Il piano lo conta come se ne avessi uno: aggiorna l'attrezzatura qui sotto se ce l'hai.</p>` : ''}
  <p class="attsum">La tua attrezzatura: ${ATTREZZI.filter(([id]) => S.attrezzi[id]).map(([id, n, , uno]) => S.attrezzi[id] === 1 ? `1 ${esc(uno)}` : `${S.attrezzi[id]} ${esc(n.replace(/ \(.*\)/, '').toLowerCase())}`).join(', ') || 'niente'} · <a href="#attrezzi">cambia</a></p>
  <div class="kpi">
    <div><b>${ora(P.inizio)}</b><span>inizi${giorno(P.inizio) ? ' · ' + giorno(P.inizio) : ''}</span></div>
    <div><b>${durata(P.L)}</b><span>prima di andare a tavola</span></div>
    <div><b>${durata(P.mani)}</b><span>con le mani occupate</span></div>
    ${P.uscite.length > 1 ? `<div><b>${durata(P.uscite.reduce((a, u) => a + u.seduto, 0))}</b><span>seduto a tavola</span></div>` : ''}
  </div>
  ${servizioHtml(P)}
  <h2>Cosa cambia con la tua attrezzatura</h2>
  <p class="big-line">${collo ? `Ti ${collo.nome === 'le tue mani' || collo.nome === 'il numero di fuochi' ? (collo.nome === 'le tue mani' ? 'rallentano' : 'rallenta') : 'rallenta'} soprattutto ${esc(collo.nome)}: ${esc(collo.cosa)} saresti pronto ${durata(-collo.d)} prima.` : 'Nessun attrezzo in più ti farebbe finire prima: comandano i tempi di cottura.'}</p>
  <ul class="imp-l">
    <li><div class="ih"><b>Le tue mani</b><span>occupate ${durata(I.maniOcc)} su ${durata(M)}</span></div><div class="occ"><i style="width:${Math.round(I.maniOcc / M * 100)}%"></i></div><p>${I.aiuto <= -60 ? `<b>Con una persona che ti aiuta: pronto ${durata(-I.aiuto)} prima.</b>` : 'Un aiuto in cucina non ti farebbe finire prima.'}</p></li>
    ${I.righe.map(rigaAtt).join('')}
  </ul>
  <div class="vtl" role="radiogroup" aria-label="Linea del tempo">
    <label class="tog"><input type="radio" name="vtl" value="ricetta" ${S.vistaTl !== 'attrezzo' ? 'checked' : ''}> Per ricetta</label>
    <label class="tog"><input type="radio" name="vtl" value="attrezzo" ${S.vistaTl === 'attrezzo' ? 'checked' : ''}> Per attrezzo</label>
  </div>
  <div class="tl" role="img" aria-label="Linea del tempo dei passaggi">
    <div class="row"><span class="lab">Tu</span><div class="track">${righe.map(({ x, o }) => barra(x, o, true)).join('')}</div></div>
    <div class="row"><span class="lab">A tavola</span><div class="track">${P.uscite.map(u => `<span class="bar tav" style="left:${pc(u.s)};width:${pc(Math.max(u.e - u.s, M / 200))}" title="${esc(u.nome)} in tavola alle ${ora(P.inizio + u.s * 1000)}"></span>`).join('')}</div></div>
    ${S.vistaTl === 'attrezzo'
      ? Object.entries(I.C).flatMap(([a, ls]) => ls.map((l, i) => `<div class="row"><span class="lab">${esc(nomeCorsia(a, i, ls.length))}</span><div class="track">${blocchiBar(a, l)}</div></div>`)).join('')
      : P.sel.map(({ r }) => `<div class="row"><span class="lab" style="color:${colore(r.id)}">${esc(r.titolo)}</span><div class="track">${righe.filter(y => y.x.r.id === r.id).map(({ x, o }) => barra(x, o, false)).join('')}</div></div>`).join('')}
    <div class="row axis"><span class="lab"></span><div class="track">${tacche.map(t => `<span class="tick" style="left:${pc(t)}">${ora(P.inizio + t * 1000)}</span>`).join('')}</div></div>
  </div>
  <p class="legend"><span class="sw"></span> mani occupate <span class="sw pas"></span> va da solo <span class="sw tav"></span> a tavola${S.vistaTl === 'attrezzo' ? ' · il colore indica la ricetta' : ''}</p>
  <h2>Quando serve ogni attrezzo</h2>
  <ul class="quando">${Object.entries(I.C).flatMap(([a, ls]) => ls.flatMap((l, i) => l.blocchi.map(b => ({ a, i, n: ls.length, b })))).sort((x, y) => x.b.s - y.b.s).map(({ a, i, n, b }) => `<li style="--c:${colore(b.rid)}"><time>${ora(P.inizio + b.s * 1000)}–${ora(P.inizio + b.e * 1000)}</time><span><b>${esc(nomeCorsia(a, i, n))}</b> · ${durata(b.e - b.s)}${b.temp ? ' · ' + esc(b.temp) + ' °C' : ''}<small>${esc(ricetta(b.rid)?.titolo)}: ${esc(b.passi.join(', '))}</small></span></li>`).join('')}</ul>
  ${(() => { const pr = P.sel.filter(x => x.prima); return pr.length ? `<h2>Da preparare prima</h2><p class="lead">Questi piatti li cucini quando vuoi prima del pranzo o della cena; il giorno stesso il piano prevede solo di riscaldarli.</p><ul class="ant">${pr.map(x => `<li><span><b>${esc(x.prima.titolo)}</b> · tutta la ricetta, ${durata(durataRicetta(x.prima))}, poi si riscalda ${esc(riscTesto(riscDi(x.prima)))}. <button class="link" data-mrisc="${esc(x.prima.id)}">Falla al momento</button></span></li>`).join('')}</ul>` : ''; })()}
  ${ant.length ? `<h2>Si può fare prima</h2><ul class="ant">${ant.map(({ r, porzioni, prep, p, a, k, fatta }) => `<li><label class="tog"><input type="checkbox" data-ant="${esc(k)}" ${fatta ? 'checked' : ''} ${fatta && !mn.anticipo[k] ? 'disabled' : ''}> <span><b>${esc(prep ? prep.r.titolo : p.titolo)}</b> (${prep ? `tutta la preparazione, ${durata(durataRicetta(prep.r))}, per ${esc(r.titolo)}` : esc(doveTesto(p, r))}) · fino a ${esc(a.ore)} h prima, cioè da ${quando(P.inizio - (+a.ore || 0) * 3600000)}. ${esc(a.come || '')}</span></label>${prep ? ` ${linkPrep(r.id, prep.id, porzioni, 'Apri la ricetta')}` : ''}</li>`).join('')}</ul>` : ''}
  <h2>Cosa fai e quando${giorno(P.inizio) ? ' (' + giorno(P.inizio) + ')' : ''}</h2>
  <ol class="seq">${righe.map(({ x, o }) => `<li style="--c:${colore(x.r.id)}"><time>${ora(P.inizio + o.s * 1000)}</time><span><b>${esc(x.p.titolo)}</b> · ${doveHtml(x.p, x.r, porz[x.r.id])} · ${durata(x.dur)} ${badge(x.p)}${tecnicheDi(x.p, x.r).map(t => tecnicaHtml(t, false, true)).join('')}</span></li>`).join('')}</ol>
  ${(() => { const usate = [...new Map(P.lista.flatMap(x => tecnicheDi(x.p, x.r).map(tecnica)).filter(Boolean).map(t => [t.id, t])).values()]; return usate.length ? `<h2>Tecniche di questo menu</h2><p class="lead">Da ripassare prima di iniziare: tocca il link per la fonte.</p><ul class="tecl">${usate.map(t => `<li><b>${esc(t.nome)}</b>${t.stato === 'bozza' ? ' <span class="b ant">da verificare</span>' : ''}<small>${esc(t.attrezzo || '')}</small>${fonteHtml(t) || '<p class="src">Fonte non ancora indicata.</p>'}</li>`).join('')}</ul>` : ''; })()}
`;
}

function vociSpesa(M) {
  const voci = {};
  for (const { r, porzioni } of scelteMenu(M)) for (const i of r.ingredienti) {
    if (/^acqua$/i.test(i.nome)) continue; // l'acqua non si compra
    const k = (i.nome + '|' + i.u).toLowerCase();
    const v = voci[k] ||= { nome: i.nome, u: i.u, q: 0, reparto: i.reparto || 'Altro', ricette: [], opz: true, k };
    v.q += i.q * porzioni / r.porzioni; v.opz = v.opz && !!i.opzionale;
    const da = doveTesto(i, r); if (!v.ricette.includes(da)) v.ricette.push(da);
  }
  return voci;
}
function spesaHtml(M) {
  const sel = scelteMenu(M);
  if (!sel.length) return '<p class="lead">Questo menu non ha piatti: aggiungili dalla scheda <a href="#ricette">Ricette</a>.</p>';
  const voci = vociSpesa(M);
  const rep = {}; Object.values(voci).forEach(v => (rep[v.reparto] ||= []).push(v));
  return `
  <p class="lead">Quantità già sommate per ${sel.map(x => esc(x.r.titolo) + ' (' + x.porzioni + ')').join(' e ')}. Spunta quello che hai già in casa.</p>
  ${Object.entries(rep).map(([n, vs]) => `<h2>${esc(n)}</h2><ul class="spesa">${vs.map(v => `<li class="${M.spesaOk[v.k] ? 'ok' : ''}"><label class="tog"><input type="checkbox" data-sp="${esc(v.k)}" ${M.spesaOk[v.k] ? 'checked' : ''}><span><b>${esc(v.nome)}</b>${v.opz ? ' (facoltativo)' : ''}<small>${v.ricette.map(esc).join(', ')}</small></span></label><em>${v.q > 0 ? qta(v.q, v.u) : 'q.b.'}</em></li>`).join('')}</ul>`).join('')}
  <button class="pri" id="copia">Copia la lista da comprare</button> <span id="copMsg" role="status"></span>
  <textarea id="copTxt" class="hid" readonly></textarea>`;
}

// ---------- locandine (immagini PNG disegnate su canvas) ----------
const FNT = (w, px) => `${w} ${px}px "Plus Jakarta Sans", system-ui, sans-serif`;
// accorcia con i puntini se il testo non entra nella larghezza
function taglia(ctx, testo, larg) {
  testo = String(testo || '');
  if (ctx.measureText(testo).width <= larg) return testo;
  while (testo.length > 1 && ctx.measureText(testo + '…').width > larg) testo = testo.slice(0, -1);
  return testo.trimEnd() + '…';
}
function aCapo(ctx, testo, larg) {
  const out = []; let riga = '';
  for (const p of String(testo || '').split(/\s+/).filter(Boolean)) {
    const prova = riga ? riga + ' ' + p : p;
    if (ctx.measureText(prova).width > larg && riga) { out.push(riga); riga = p; } else riga = prova;
  }
  if (riga) out.push(riga);
  return out;
}
async function caricaFont() { try { await Promise.all(['400', '600', '800'].map(w => document.fonts.load(FNT(w, 40)))); } catch (e) { } }
function quandoMenu(M, P) {
  const fine = P.inizio + P.L * 1000;
  return M.data ? `${dataLunga(M.data)} · ore ${M.ora || '20:00'}` : `${new Date(fine).toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })} · ore ${ora(fine)}`;
}

// Locandina per gli invitati: nome, data, piatti per portata, diete comuni.
async function locandinaInvitati(M) {
  await caricaFont();
  const W = 1080, H = 1350, pad = 90, c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), sel = scelteMenu(M), P = calcolaPiano(M);
  x.fillStyle = '#151515'; x.fillRect(0, 0, W, H);
  // una fila di "piatti" nei colori delle ricette, in alto a destra, sopra il titolo
  sel.slice(0, 6).forEach(({ r }, i) => { x.fillStyle = colore(r.id); x.beginPath(); x.arc(W - pad - 46 - i * 84, 118, 42, 0, Math.PI * 2); x.fill(); x.strokeStyle = '#151515'; x.lineWidth = 6; x.stroke(); });
  x.globalAlpha = 1;
  // le portate nell'ordine del servizio
  const gruppi = servizio(M).map(g => ({ nome: '', uno: g.nome, piu: g.nome, piatti: sel.filter(x => g.ids.includes(x.r.id)) })).filter(g => g.piatti.length);
  const comuni = [...['vegano', 'vegetariano'].filter(d => sel.length && sel.every(({ r }) => dieteDi(r).has(d))).slice(0, 1), ...(sel.length && sel.every(({ r }) => senza(r, 'glutine')) ? ['senza glutine'] : [])];
  // impagina con una scala che si riduce finché tutto entra
  const impagina = (k, disegna) => {
    let y = 330;
    x.font = FNT(800, 112 * k); const tit = aCapo(x, M.nome, W - pad * 2);
    if (disegna) { x.fillStyle = '#fff'; tit.forEach((t, i) => x.fillText(t, pad, y + i * 112 * k)); }
    y += (tit.length - 1) * 112 * k + 64 * k;
    x.font = FNT(600, 36 * k); if (disegna) { x.fillStyle = '#ff7a5c'; x.fillText(quandoMenu(M, P), pad, y); }
    y += 90 * k;
    for (const g of gruppi) {
      x.font = FNT(600, 26 * k); if (disegna) { x.fillStyle = '#9d9da3'; x.fillText(g.piatti.length > 1 ? g.piu : g.uno, pad, y); }
      y += 52 * k;
      for (const { r } of g.piatti) {
        x.font = FNT(800, 48 * k); const tt = aCapo(x, r.titolo, W - pad * 2 - 36);
        if (disegna) { x.fillStyle = colore(r.id); x.beginPath(); x.arc(pad + 10, y - 16 * k, 10 * k, 0, Math.PI * 2); x.fill(); x.fillStyle = '#fff'; tt.forEach((t, i) => x.fillText(t, pad + 36, y + i * 56 * k)); }
        y += (tt.length - 1) * 56 * k + 40 * k;
        x.font = FNT(400, 27 * k); const dd = aCapo(x, r.descrizione || '', W - pad * 2 - 36).slice(0, 2);
        if (disegna) { x.fillStyle = '#c9c9ce'; dd.forEach((t, i) => x.fillText(t, pad + 36, y + i * 36 * k)); }
        y += dd.length * 36 * k + 30 * k;
      }
      y += 18 * k;
    }
    return y;
  };
  let k = 1; while (k > 0.55 && impagina(k, false) > H - 170) k -= 0.05;
  impagina(k, true);
  if (comuni.length) {
    const testo = 'Tutto il menu è ' + comuni.join(', ');
    x.font = FNT(600, 28); const w = x.measureText(testo).width + 48;
    x.fillStyle = '#16352a'; x.beginPath(); x.roundRect(pad, H - 150, w, 56, 8); x.fill();
    x.fillStyle = '#8fe0b6'; x.fillText(testo, pad + 24, H - 112);
  }
  x.font = FNT(400, 22); x.fillStyle = '#6b6b70'; x.fillText('Cucina guidata', pad, H - 50);
  return c;
}

// Programma della serata: orari e passaggi, per chi cucina.
async function locandinaProgramma(M) {
  await caricaFont();
  const P = calcolaPiano(M);
  // passaggi e uscite delle portate, in ordine di tempo (a parità d'ora prima il passaggio)
  const righe = [...P.lista.map(z => ({ z, o: P.out[z.k], t: P.out[z.k].s, n: 0 })), ...(P.uscite.length > 1 || P.uscite.length && P.lista.length ? P.uscite.map(u => ({ u, t: u.s, n: 1 })) : [])].sort((a, b) => a.t - b.t || a.n - b.n);
  const ant = [...scelteMenu(M).filter(({ r }) => M.riscalda?.[r.id] && riscDi(r)).map(({ r }) => ({ r, p: { titolo: 'Tutta la ricetta, da riscaldare' } })),
    ...scelteMenu(M).filter(({ r }) => !(M.riscalda?.[r.id] && riscDi(r))).flatMap(({ r }) => [...(r.prep || []).filter(q => M.anticipo?.[chiaveSotto(r.id, q.id)]).map(q => ({ r, p: { titolo: q.r.titolo } })), ...r.passaggi.filter(p => M.anticipo?.[r.id + ':' + p.id]).map(p => ({ r, p }))])];
  const W = 1080, pad = 80, rh = 66, testa = 370, hAnt = ant.length ? 90 + ant.length * 50 : 0;
  const H = testa + hAnt + 90 + righe.length * rh + 120;
  const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d');
  x.fillStyle = '#f4f3ef'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#ff5a36'; x.fillRect(0, 0, W, 14);
  x.fillStyle = '#6b6b70'; x.font = FNT(600, 28); x.fillText('Programma', pad, 110);
  x.fillStyle = '#151515'; x.font = FNT(800, 76); x.fillText(aCapo(x, M.nome, W - pad * 2)[0] || '', pad, 195);
  x.font = FNT(600, 32); x.fillStyle = '#c2401f';
  x.fillText(`Si parte ${quando(P.inizio)} · ${P.uscite.length > 1 ? 'prima portata' : 'in tavola'} ${quando(P.inizio + P.L * 1000)}`, pad, 255);
  x.font = FNT(400, 24); x.fillStyle = '#6b6b70';
  x.fillText(`${durata(P.M)} in tutto, di cui ${durata(P.mani)} con le mani occupate`, pad, 300);
  x.fillText('● mani occupate     ○ va da solo', pad, 338);
  let y = testa;
  if (ant.length) {
    x.font = FNT(800, 32); x.fillStyle = '#151515'; x.fillText('Già fatto prima', pad, y + 30); y += 80;
    for (const { r, p } of ant) { x.font = FNT(600, 28); x.fillStyle = '#151515'; x.fillText(taglia(x, '✓ ' + p.titolo, 560), pad, y); x.font = FNT(400, 24); x.fillStyle = '#6b6b70'; x.textAlign = 'right'; x.fillText(taglia(x, r.titolo, 320), W - pad, y); x.textAlign = 'left'; y += 50; }
    y += 10;
  }
  x.font = FNT(800, 32); x.fillStyle = '#151515'; x.fillText('Il giorno stesso', pad, y + 30); y += 90;
  let pari = 0;
  righe.forEach(({ z, o, u }) => {
    if (u) {
      // uscita di una portata: riga scura, con il tempo da seduto o in cucina fino alla successiva
      x.fillStyle = '#151515'; x.beginPath(); x.roundRect(pad - 20, y - 46, W - pad * 2 + 40, rh + 4, 8); x.fill();
      x.font = FNT(800, 28); x.fillStyle = '#fff'; x.fillText(ora(P.inizio + u.s * 1000), pad, y);
      const nota = u.seduto < 60 ? 'resti in cucina' : u.cucina < 60 ? `seduto ${durata(u.e - u.s)}` : `seduto ${durata(u.seduto)} · cucina ${durata(u.cucina)}`;
      x.font = FNT(600, 22); x.fillStyle = u.seduto < 60 ? '#ffb199' : '#8fe3b5'; x.textAlign = 'right'; x.fillText(nota, W - pad, y); const ln = x.measureText(nota).width; x.textAlign = 'left';
      x.font = FNT(800, 28); x.fillStyle = '#fff'; x.fillText(taglia(x, 'In tavola · ' + u.nome, W - pad - ln - 30 - (pad + 150)), pad + 150, y);
      y += rh; pari = 0; return;
    }
    if (pari++ % 2 === 0) { x.fillStyle = '#ebe9e3'; x.beginPath(); x.roundRect(pad - 20, y - 44, W - pad * 2 + 40, rh, 6); x.fill(); }
    x.font = FNT(800, 28); x.fillStyle = '#151515'; x.fillText(ora(P.inizio + o.s * 1000), pad, y);
    x.fillStyle = colore(z.r.id); x.strokeStyle = colore(z.r.id); x.lineWidth = 4;
    x.beginPath(); x.arc(pad + 122, y - 10, 10, 0, Math.PI * 2); z.tipo === 'attivo' ? x.fill() : x.stroke();
    // a destra: piatto (accorciato) e durata, allineati al margine
    x.font = FNT(400, 22); x.fillStyle = '#6b6b70';
    const dur = ' · ' + durata(z.dur), dx = W - pad;
    const nome = taglia(x, z.p.nomeSotto || z.r.titolo, 310 - x.measureText(dur).width);
    x.textAlign = 'right'; x.fillText(nome + dur, dx, y); x.textAlign = 'left';
    x.font = FNT(600, 28); x.fillStyle = '#151515';
    x.fillText(taglia(x, z.p.titolo, dx - 330 - (pad + 150)), pad + 150, y);
    y += rh;
  });
  x.font = FNT(400, 22); x.fillStyle = '#8a8a90'; x.fillText('Cucina guidata', pad, H - 50);
  return c;
}

function mostraLocandina(c, titolo) {
  const url = c.toDataURL('image/png');
  const file = (titolo || 'menu').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.png';
  const ov = document.createElement('div'); ov.className = 'overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-label', titolo);
  ov.innerHTML = `<div class="ov-in"><div class="sbtop"><b>${esc(titolo)}</b><button id="ovChiudi">Chiudi</button></div>
    <img src="${url}" alt="${esc(titolo)}">
    <p class="meta">Sul telefono tieni premuta l'immagine per salvarla o condividerla; sul computer usa «Scarica».</p>
    <div class="sbtop"><button class="pri" id="ovCondividi" hidden>Condividi</button><a class="btnlink" href="${url}" download="${esc(file)}">Scarica PNG</a></div></div>`;
  document.body.appendChild(ov);
  const chiudi = () => { ov.remove(); document.removeEventListener('keydown', esci); };
  const esci = e => { if (e.key === 'Escape') chiudi(); };
  document.addEventListener('keydown', esci);
  ov.addEventListener('click', e => { if (e.target === ov) chiudi(); });
  ov.querySelector('#ovChiudi').onclick = chiudi;
  c.toBlob(b => {
    try {
      const f = new File([b], file, { type: 'image/png' });
      if (navigator.canShare?.({ files: [f] })) { const bt = ov.querySelector('#ovCondividi'); bt.hidden = false; bt.onclick = () => navigator.share({ files: [f], title: titolo }).catch(() => { }); }
    } catch (e) { }
  }, 'image/png');
  ov.querySelector('#ovChiudi').focus();
}

// ---------- scheda completa di una ricetta (modale) ----------
// Mostra tutti i dettagli e le quantità per il numero di persone scelto. Le persone scelte qui
// restano come porzioni della ricetta (anche nella selezione, se è selezionata).
let dettaglio = null;
function porzDi(r) { return S.sel[r.id] || S.porz?.[r.id] || r.porzioni; }
function apriRicetta(id) {
  const r = ricetta(id); if (!r) return;
  dettaglio = { id, ultimoFuoco: document.activeElement, modifica: false };
  disegnaDettaglio(true);
  $('#dettaglio').scrollTop = 0;
}
// Apre una sotto-ricetta con le dosi che servono alla ricetta "rid" per "pers" persone.
// "prec" è la scheda da cui si arriva: «Torna a…» la riapre dov'era.
function apriPrep(rid, sid, pers) {
  const madre = ricetta(rid); if (!madre || !ricetta(sid)) return;
  const prec = dettaglio && !dettaglio.proposta && dettaglio.id === rid ? { ...dettaglio, scorri: $('#dettaglio')?.scrollTop || 0, modifica: false } : null;
  dettaglio = { id: sid, per: { id: rid, pers: pers || porzDi(madre) }, prec, ultimoFuoco: dettaglio?.ultimoFuoco || document.activeElement, modifica: false };
  disegnaDettaglio(true);
  $('#dettaglio').scrollTop = 0;
}
function tornaMadre() {
  const { prec, per, ultimoFuoco } = dettaglio;
  if (!prec) { dettaglio = { id: per.id, ultimoFuoco, modifica: false }; disegnaDettaglio(true); $('#dettaglio').scrollTop = 0; return; }
  dettaglio = prec; disegnaDettaglio(true); $('#dettaglio').scrollTop = prec.scorri;
}
function chiudiRicetta() {
  const ov = $('#dettaglio'); if (ov) ov.remove();
  document.body.style.overflow = '';
  const f = dettaglio?.ultimoFuoco; dettaglio = null;
  mostra(); try { f?.isConnected && f.focus?.(); } catch (e) { }
}
function disegnaDettaglio(primo) {
  // pro: una ricetta importata ancora da confermare (non è salvata)
  const pro = dettaglio?.proposta || null, trovaPro = id => (dettaglio.extra || []).find(x => x.id === id) || grezza(id);
  const r = pro ? espandi(pro, trovaPro) : ricetta(dettaglio?.id); if (!r) return;
  // madre: la ricetta da cui si è aperta questa sotto-ricetta; le dosi sono quelle che servono a lei
  const madre = dettaglio.per ? ricetta(dettaglio.per.id) : null, inPrep = madre?.prep?.find(q => q.id === r.id);
  const pers = inPrep ? dettaglio.per.pers / madre.porzioni * inPrep.dose * r.porzioni : pro ? (dettaglio.pers || r.porzioni) : porzDi(r), on = !pro && !!S.sel[r.id], al = allergeniDi(r), att = serveA(r);
  const errori = pro ? [...valida(pro, trovaPro), ...(dettaglio.extra || []).flatMap(x => valida(x, trovaPro).map(e => `${x.titolo}: ${e}`))] : [];
  const diete = [...DIETE.filter(d => dieteDi(r).has(d)).slice(0, 1), ...(senza(r, 'glutine') ? ['senza glutine'] : [])];
  const mie = r.proprie || r, perChi = inPrep ? `${madre.titolo}${Number.isInteger(dettaglio.per.pers) ? `, ${dettaglio.per.pers} ${dettaglio.per.pers === 1 ? 'persona' : 'persone'}` : ''}` : '';
  const rigaIng = i => `<li><span>${esc(i.nome)}${i.opzionale ? ' <small>facoltativo</small>' : ''}${inPrep?.forniti.has(i.id) ? ' <small>arriva dalla ricetta</small>' : ''}</span><b>${typeof i.q === 'number' && i.q > 0 ? qta(i.q * pers / r.porzioni, i.u || '') : 'q.b.'}</b></li>`;
  const passoHtml = p => { const serve = (r.prep || []).filter(q => !pro && (p.dopo || []).includes(q.id)); return `<li><div><b>${esc(p.titolo)}</b> <span class="meta">· ${durata(p.durata)}</span> ${badge(p)}${p.anticipabile ? ' <span class="b ant">anticipabile</span>' : ''}</div>${p.testo ? `<p>${esc(p.testo)}</p>` : ''}${serve.length ? `<p class="serve">Servono: ${serve.map(q => linkPrep(r.id, q.id, pers, q.r.titolo)).join(', ')}</p>` : ''}${tecnicheDi(p, r).map(t => tecnicaHtml(t, false, true)).join('')}</li>`; };
  const mod = !pro && !!dettaglio.modifica;
  const ingr = mod
    ? mie.ingredienti.map((i, k) => `<li class="ied"><input data-ei="${k}" data-f="nome" value="${esc(i.nome)}" maxlength="60" aria-label="Ingrediente"><input data-ei="${k}" data-f="q" type="number" inputmode="decimal" min="0" step="any" value="${typeof i.q === 'number' ? Math.round(i.q * pers / r.porzioni * 10) / 10 : ''}" aria-label="Quantità"><select data-ei="${k}" data-f="u" aria-label="Unità">${['g', 'ml', 'pz'].map(u => `<option ${i.u === u ? 'selected' : ''}>${u}</option>`).join('')}</select><button data-edel="${k}" aria-label="Togli ${esc(i.nome)}">×</button></li>`).join('')
    : [...mie.ingredienti.map(i => rigaIng(i)), ...(r.prep || []).flatMap(q => [`<li class="gr">${pro ? `<b>${esc(q.r.titolo)}</b>` : `<button class="link inl" data-prep="${esc(q.id)}" data-in="${esc(r.id)}" data-pers="${pers}">${esc(q.r.titolo)} ›</button>`}</li>`, ...r.ingredienti.filter(i => i.sotto === q.id).map(i => rigaIng(i))])].join('');
  let ov = $('#dettaglio');
  // un campo che perde il fuoco mentre si ridisegna non deve far ripartire il disegno
  if (ov) ov.querySelectorAll('[data-ei]').forEach(el => { el.onchange = null; });
  if (!ov) { ov = document.createElement('div'); ov.id = 'dettaglio'; ov.className = 'overlay'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); document.body.appendChild(ov); document.body.style.overflow = 'hidden'; }
  ov.setAttribute('aria-label', r.titolo);
  ov.innerHTML = `<div class="ov-in det" style="--c:${colore(r.id)}">
    ${pro ? `<p class="probanner">Ricetta importata${dettaglio.da ? ' ' + esc(dettaglio.da) : ''}: controlla e conferma.${dettaglio.stima ? ' Tipo e durata dei passaggi sono stimati.' : ''}</p>` : ''}
    ${inPrep ? `<button class="link torna" id="detTorna">‹ ${esc(madre.titolo)}</button>` : ''}
    <div class="det-h"><div><h2>${esc(r.titolo)}</h2><p class="meta">${esc(portataDi(r))} · ${durata(durataRicetta(r))} · ${contaPassi(r)}</p></div><button class="det-x" id="detChiudi" aria-label="Chiudi">×</button></div>
    ${r.descrizione ? `<p>${esc(r.descrizione)}</p>` : ''}
    <dl class="info">
      <dt>Speciali</dt><dd>${diete.length ? diete.map(esc).join(', ') : '—'}</dd>
      <dt>Allergeni</dt><dd>${al ? (al.size ? ALLERGENI.filter(([a]) => al.has(a)).map(([, n]) => esc(n)).join(', ') : 'nessuno') : 'non indicati'}</dd>
      <dt>Calorie</dt><dd>${kcalDi(r) ? `circa ${kcalDi(r)} kcal a porzione${inPrep ? '' : ` · ${Math.round(kcalDi(r) * pers / 10) * 10} kcal in tutto per ${pers}`}` : 'non indicate'}</dd>
      <dt>Attrezzi</dt><dd>${att.length ? att.map(a => S.attrezzi[a] ? esc(NOME_ATT[a]) : `<span class="miss">${esc(NOME_ATT[a])} (non ce l'hai)</span>`).join(', ') : '—'}</dd>
      <dt>Riscaldabile</dt><dd>${riscDi(r) ? 'sì, ' + esc(riscTesto(riscDi(r))) : 'no'}</dd>
    </dl>
    <section><div class="det-s"><h3>Ingredienti</h3>${inPrep ? `<span class="meta">dosi per ${esc(perChi)}</span></div>` : `<div class="por" aria-label="Persone"><button data-detp="-1" aria-label="Una persona in meno">−</button><b>${pers}</b><button data-detp="1" aria-label="Una persona in più">+</button><span>${pers === 1 ? 'persona' : 'persone'}</span></div></div>`}
      <ul class="ingr">${ingr}</ul>
      ${mod ? `<div class="edbar"><button id="eAdd">+ Aggiungi ingrediente</button><button id="eFine" class="pri">Fatto</button></div><p class="meta">Le quantità che scrivi sono per ${inPrep ? esc(perChi) : `${pers} ${pers === 1 ? 'persona' : 'persone'}`}.${r.prep ? ` Per cambiare ${r.prep.map(q => esc(q.r.titolo)).join(', ')} apri la loro ricetta.` : ''}${usataIn(r.id).length ? ` La modifica vale in tutti i piatti che usano questa base: ${usataIn(r.id).map(x => esc(x.titolo)).join(', ')}.` : ''}</p>`
        : pro ? '' : `<div class="edbar"><button id="eMod">Modifica ingredienti</button>${r.modificata ? '<button id="eRip" class="link">Ripristina l\'originale</button>' : ''}</div>`}
      ${r.modificata && !mod ? '<p class="meta">Ingredienti modificati da te: valgono anche per spesa e guida in cucina.</p>' : ''}
      ${pers !== r.porzioni && !mod && !inPrep ? `<p class="meta">La ricetta è per ${r.porzioni}: le quantità sono ricalcolate.</p>` : ''}</section>
    ${!inPrep && !pro && usataIn(r.id).length ? `<section><h3>Usata in</h3><p class="serve">${usataIn(r.id).map(x => `<button class="link inl" data-apri="${esc(x.id)}">${esc(x.titolo)}</button>`).join(', ')}</p></section>` : ''}
    ${r.prep && !pro ? `<section><h3>Preparazioni</h3>${prepRighe(r, pers)}</section>` : ''}
    ${pro || inPrep ? '' : `<section><h3>Prepararla prima</h3><div class="riscbox">
      <button class="sw1" id="eRisc" role="switch" aria-checked="${!!riscDi(r)}"><i aria-hidden="true"></i>Si può preparare prima e riscaldare</button>
      ${riscDi(r) ? `<div class="riscopt"><select id="eRiscR" aria-label="Come si riscalda">${Object.entries(RISC).map(([k, n]) => `<option value="${k}" ${riscDi(r).risorsa === k ? 'selected' : ''}>${n.charAt(0).toUpperCase() + n.slice(1)}</option>`).join('')}</select>
        <div class="por" aria-label="Minuti per riscaldare"><button id="eRiscM" aria-label="5 minuti in meno">−</button><b>${Math.round(riscDi(r).durata / 60)} min</b><button id="eRiscP" aria-label="5 minuti in più">+</button></div></div>` : ''}
      <p class="meta">Nel menu potrai scegliere «Falla prima»: la cucini quando vuoi e il giorno stesso il piano prevede solo di riscaldarla.</p></div></section>`}
    ${pro ? '' : `<section><h3>Le tue note</h3><textarea id="eNote" rows="3" maxlength="2000" placeholder="Es. meno sale, usare la pentola grande, piaciuta molto…">${esc(r.note || '')}</textarea></section>`}
    ${pro && r.prep ? r.prep.map(q => `<section><h3>${esc(q.r.titolo)}</h3><ol class="pass">${r.passaggi.filter(p => p.sotto === q.id).map(passoHtml).join('')}</ol></section>`).join('') : ''}
    <section><h3>Passaggi</h3><ol class="pass">${mie.passaggi.map(passoHtml).join('')}</ol></section>
    ${r.fonte ? `<p class="meta">Fonte: ${urlSicuro(r.fonte.url || r.fonte) ? `<a href="${esc(r.fonte.url || r.fonte)}" target="_blank" rel="noopener noreferrer">${esc(r.fonte.titolo || r.fonte.url || r.fonte)}</a>` : esc(r.fonte.titolo || String(r.fonte))}</p>` : ''}
    ${pro ? `<div class="det-f">${errori.length ? `<p class="warn">Questa ricetta non si può ancora aggiungere: ${errori.map(esc).join(' ')}</p>` : ''}<div class="det-fb"><button class="pri" id="proOk" ${errori.length ? 'disabled' : ''}>Aggiungi alle ricette</button><button id="proNo">Scarta</button></div></div>`
      : `<div class="det-f"><div class="det-fb">${inPrep ? `<button class="pri" id="detTorna2">Torna a ${esc(madre.titolo)}</button>` : `<button class="${on ? '' : 'pri'}" id="detSel">${on ? '✓ Selezionata · togli' : 'Seleziona per il menu'}</button>`}<a class="btnlink wa" href="https://wa.me/?text=${encodeURIComponent(testoCondivisione(r, pers, perChi))}" target="_blank" rel="noopener noreferrer">WhatsApp</a></div></div>`}
  </div>`;
  ov.onclick = e => { if (e.target === ov) chiudiRicetta(); };
  $('#detChiudi').onclick = chiudiRicetta;
  if (pro) {
    $('#proOk').onclick = () => confermaProposta();
    $('#proNo').onclick = () => chiudiRicetta();
    ov.querySelectorAll('[data-detp]').forEach(b => b.onclick = () => { dettaglio.pers = Math.max(1, Math.min(99, pers + +b.dataset.detp)); disegnaDettaglio(); });
    if (primo) $('#detChiudi').focus();
    return;
  }
  for (const b of ['#detTorna', '#detTorna2']) if ($(b)) $(b).onclick = tornaMadre;
  if ($('#detSel')) $('#detSel').onclick = () => { if (S.sel[r.id]) delete S.sel[r.id]; else S.sel[r.id] = porzDi(r); salva(); disegnaDettaglio(); };
  ov.querySelectorAll('[data-detp]').forEach(b => b.onclick = () => {
    const n = Math.max(1, Math.min(99, pers + +b.dataset.detp));
    if (S.sel[r.id]) S.sel[r.id] = n; S.porz = { ...(S.porz || {}), [r.id]: n }; salva(); disegnaDettaglio();
  });
  // modifica degli ingredienti: si salva a ogni cambio, sopra la ricetta originale
  const ingMod = () => (grezza(r.id).ingredienti).map(i => ({ ...i }));
  const salvaMod = patch => { S.mod = { ...(S.mod || {}), [r.id]: { ...(S.mod?.[r.id] || {}), ...patch } }; salva(); };
  $('#eMod') && ($('#eMod').onclick = () => { dettaglio.modifica = true; disegnaDettaglio(); });
  $('#eFine') && ($('#eFine').onclick = () => { dettaglio.modifica = false; disegnaDettaglio(); });
  $('#eRip') && ($('#eRip').onclick = () => { const m = { ...(S.mod?.[r.id] || {}) }; delete m.ingredienti; S.mod = { ...(S.mod || {}), [r.id]: m }; salva(); disegnaDettaglio(); });
  $('#eAdd') && ($('#eAdd').onclick = () => { const l = ingMod(); let n = 1; while (l.some(i => i.id === 'mio' + n)) n++; l.push({ id: 'mio' + n, nome: 'Nuovo ingrediente', q: 0, u: 'g', reparto: 'Altro' }); salvaMod({ ingredienti: l }); disegnaDettaglio(); ov.querySelector(`[data-ei="${l.length - 1}"][data-f="nome"]`)?.select(); });
  ov.querySelectorAll('[data-edel]').forEach(b => b.onclick = () => { const l = ingMod(); l.splice(+b.dataset.edel, 1); salvaMod({ ingredienti: l }); disegnaDettaglio(); });
  ov.querySelectorAll('[data-ei]').forEach(el => el.onchange = () => {
    const l = ingMod(), i = l[+el.dataset.ei]; if (!i) return;
    if (el.dataset.f === 'nome') i.nome = el.value.trim().slice(0, 60) || i.nome;
    else if (el.dataset.f === 'u') i.u = ['g', 'ml', 'pz'].includes(el.value) ? el.value : i.u;
    else { const v = parseFloat(String(el.value).replace(',', '.')); i.q = Number.isFinite(v) && v >= 0 ? v * r.porzioni / pers : i.q; }
    // si salva senza ridisegnare: il campo resta com'è e il tocco successivo non va perso
    salvaMod({ ingredienti: l });
  });
  $('#eNote').oninput = e => salvaMod({ note: e.target.value.slice(0, 2000) });
  // preparabile prima e riscaldabile: si salva sopra la ricetta (false = "no", anche se l'originale dice sì)
  const rx = !inPrep && riscDi(r);
  if (!inPrep) $('#eRisc').onclick = () => { salvaMod({ riscaldabile: rx ? false : (riscDi(originale(r.id)) || { risorsa: 'forno', durata: 600, temperatura: 180 }) }); disegnaDettaglio(); };
  if (rx) {
    $('#eRiscR').onchange = e => { const v = { ...rx, risorsa: e.target.value }; if (v.risorsa === 'forno') v.temperatura = rx.temperatura || 180; else delete v.temperatura; salvaMod({ riscaldabile: v }); disegnaDettaglio(); };
    $('#eRiscM').onclick = () => { salvaMod({ riscaldabile: { ...rx, durata: Math.max(300, rx.durata - 300) } }); disegnaDettaglio(); };
    $('#eRiscP').onclick = () => { salvaMod({ riscaldabile: { ...rx, durata: Math.min(3600, rx.durata + 300) } }); disegnaDettaglio(); };
  }
  if (primo) $('#detChiudi').focus();
}
document.addEventListener('keydown', e => { if (e.key === 'Escape' && dettaglio) chiudiRicetta(); });

// ---------- vista Menu ----------
// Elenco dei piatti raggruppati per portata, nell'ordine del servizio, con le pause tra una
// portata e l'altra. Si trascina ⠿ sulla portata per cambiarne l'ordine e ⠿ sul piatto per
// spostarlo (anche in un'altra portata).
function menuListaHtml(M, P) {
  if (!M.ricette.length) return '';
  const usc = servizio(M), orari = Object.fromEntries((P.uscite || []).map(u => [u.u, u.s]));
  const piatto = x => { const r = ricetta(x.id); if (!r) return ''; return `<li class="dish" data-rid="${esc(r.id)}" style="--c:${colore(r.id)}">
      <button class="grip dg" data-dgrip="${esc(r.id)}" aria-label="Sposta ${esc(r.titolo)}: trascina">⠿</button>
      <span class="nm">${esc(r.titolo)}</span>
      <select data-mcorso="${esc(r.id)}" aria-label="Portata di ${esc(r.titolo)}">${CORSI_TUTTI.map(([c, uno]) => `<option value="${c}" ${corsoMenu(x) === c ? 'selected' : ''}>${esc(uno)}</option>`).join('')}</select>
      <div class="por"><button data-mpor="${esc(r.id)}" data-d="-1" aria-label="Meno porzioni">−</button><b>${x.porzioni}</b><button data-mpor="${esc(r.id)}" data-d="1" aria-label="Più porzioni">+</button></div>
      ${riscDi(r) ? `<button class="rchip" data-mrisc="${esc(r.id)}" aria-pressed="${!!M.riscalda?.[r.id]}" title="Si prepara prima e si riscalda ${esc(riscTesto(riscDi(r)))}">${M.riscalda?.[r.id] ? '✓ Fatta prima' : 'Falla prima'}</button>` : ''}
      <button class="link" data-mrim="${esc(r.id)}">Togli</button></li>`; };
  return `<ol class="ml">${usc.map((g, i) => `${i ? pausaHtml(g, usc[i - 1]) : ''}
    <li class="grp" data-u="${g.u}"><div class="gh">${usc.length > 1 ? `<button class="grip" data-grip="${g.u}" aria-label="Sposta ${esc(g.nome)}: trascina, oppure frecce su e giù">⠿</button>` : ''}<b>${esc(g.nome)}</b>${orari[g.u] != null ? `<time>${ora(P.inizio + orari[g.u] * 1000)}</time>` : ''}</div>
      <ul class="dl">${M.ricette.filter(x => g.ids.includes(x.id)).map(piatto).join('')}</ul></li>`).join('')}</ol>
  ${usc.length < 2 ? '<p class="meta">Le pause tra una portata e l\'altra compaiono quando il menu ha almeno due portate: scegli la portata di ogni piatto dal menu a tendina.</p>' : ''}`;
}
// controllo della pausa prima dell'uscita g (che segue prec)
const pausaHtml = (g, prec) => `<li class="pausa"><span class="pl">Pausa, poi ${esc(g.nome.toLowerCase())}</span><div class="pz" data-pz="${g.u}"><button data-pzd="-5" data-u="${g.u}" aria-label="5 minuti in meno">−</button><output data-pzv="${g.u}" tabindex="0" role="spinbutton" aria-valuemin="0" aria-valuemax="180" aria-valuenow="${g.pausa}" aria-label="Pausa prima di ${esc(g.nome)}, in minuti">${g.pausa} min</output><button data-pzd="5" data-u="${g.u}" aria-label="5 minuti in più">+</button></div></li>`;
// portata da dare a un piatto che entra nell'uscita u
const CORSO_USCITA = { 0: 'antipasto', 1: 'primo', 2: 'secondo', 3: 'dolce' };
function spostaPiatto(M, rid, u, primaDi) {
  const x = M.ricette.find(y => y.id === rid); if (!x) return;
  if (USCITA[corsoMenu(x)] !== u) x.corso = CORSO_USCITA[u];
  const resto = M.ricette.filter(y => y !== x);
  let i = primaDi ? resto.findIndex(y => y.id === primaDi) : -1;
  if (i < 0) { // in fondo alla sua portata
    const ultimi = resto.map((y, j) => USCITA[corsoMenu(y)] === u ? j : -1).filter(j => j >= 0);
    i = ultimi.length ? ultimi[ultimi.length - 1] + 1 : resto.length;
  }
  resto.splice(i, 0, x); M.ricette = resto; salva(); vMenu();
}

function vMenu() {
  const M = menuAtt() || S.menu[0] || null;
  if (M && S.menuAttivo !== M.id) { S.menuAttivo = M.id; salva(); }
  if (!M) { $('#main').innerHTML = '<h1>Menu</h1><p class="lead">Non hai ancora un menu. Vai su <a href="#ricette">Ricette</a>, seleziona i piatti e premi «Crea menu».</p>'; return; }
  const sesQui = S.sessione && S.sessione.menu === M.id;
  const sotto = S.sottoMenu === 'spesa' ? 'spesa' : 'piano';
  const P = calcolaPiano(M);
  $('#main').innerHTML = `
  <nav class="menus" aria-label="I tuoi menu">${S.menu.map(m => `<div class="mchip ${m.id === M.id ? 'on' : ''}">${menuDaEliminare === m.id
    ? `<span class="mq">Eliminare «${esc(m.nome)}»?${S.sessione?.menu === m.id ? ' Chiude anche la cottura.' : ''}</span><div class="mqb"><button class="mg-si" data-mdel="${esc(m.id)}">Elimina</button><button data-mno="1">No</button></div>`
    : `<button class="mg-apri" data-mapri="${esc(m.id)}"><b>${esc(m.nome)}</b><small>${esc(descMenu(m))}</small></button><button class="mg-x" data-mchiedi="${esc(m.id)}" aria-label="Elimina ${esc(m.nome)}">×</button>`}</div>`).join('')}</nav>
  <h1>${esc(M.nome)}</h1>
  <p class="meta">${esc(descMenu(M))}${sesQui ? ' · <b>cottura in corso</b>' : ''}</p>
  ${menuListaHtml(M, P)}
  ${M.ricette.length ? `<div class="loc"><button data-loc="invitati">Locandina per gli invitati</button><button data-loc="programma">Programma della serata</button></div>` : ''}
  <details id="medit" ${aperti.medit ? 'open' : ''}><summary>Modifica il menu</summary>
    <div class="form"><label>Nome <input id="mNome" value="${esc(M.nome)}" maxlength="60" autocomplete="off"></label>
    <div class="when"><label>Giorno <input type="date" id="mData" value="${esc(M.data || '')}"></label><label>Ora <input type="time" id="mOra" value="${esc(M.ora || '20:00')}"></label></div>
    <label class="tog"><input type="checkbox" id="mUeg" ${M.usaEGetta ? 'checked' : ''}> Usa e getta: si cancella quando chiudi la cottura</label>
    <button class="link danger" id="eliminaMenu">Elimina questo menu</button></div>
  </details>
  <div class="seg" role="tablist"><button data-sotto="piano" role="tab" aria-selected="${sotto === 'piano'}" class="${sotto === 'piano' ? 'on' : ''}">Piano</button><button data-sotto="spesa" role="tab" aria-selected="${sotto === 'spesa'}" class="${sotto === 'spesa' ? 'on' : ''}">Spesa</button></div>
  ${sotto === 'spesa' ? spesaHtml(M) : pianoHtml(M, P)}
  <div class="cta">${S.sessione && !sesQui ? '<p class="warn">C\'è già una cottura in corso per un altro menu: se avvii questa, quella si chiude.</p>' : ''}
  ${sesQui ? '<button class="pri big" id="vaiCucina">Torna in cucina</button>' : M.ricette.length ? `<button class="pri big" id="avvia">${P.inizio > Date.now() + 60000 ? `Cucina · si parte ${quando(P.inizio)}` : 'Inizia a cucinare'}</button>` : ''}</div>`;
}

function copia(txt, msg, ta) {
  const ok = () => { $(msg).textContent = 'Copiato.'; };
  const ripiego = () => { const t = $(ta); t.value = txt; t.classList.remove('hid'); t.select(); $(msg).textContent = 'Seleziona e copia il testo qui sotto.'; };
  try { navigator.clipboard.writeText(txt).then(ok, ripiego); } catch (e) { ripiego(); }
}

// La tua cucina: quali attrezzi hai e quanti. Il piano non usa un attrezzo per più cose
// insieme di quanti ne hai; le ricette segnalano quelli che mancano.
function vAttrezzi() {
  const usati = a => ricette().filter(r => serveA(r).includes(a)).map(r => r.titolo);
  $('#main').innerHTML = `
  <h1>Attrezzi</h1>
  <p class="lead">Indica cosa hai in cucina e quanti. Il piano non usa lo stesso attrezzo per più cose di quanti ne hai, e le ricette ti segnalano quello che manca.</p>
  <ul class="attl">${ATTREZZI.map(([id, n]) => { const h = S.attrezzi[id] || 0, u = usati(id); return `<li class="${h ? 'si' : ''}">
    <div><b>${esc(n)}</b><small>${u.length ? `Serve a: ${u.map(esc).join(', ')}` : 'Nessuna ricetta lo usa per ora'}</small></div>
    <div class="por"><button data-att="${id}" data-d="-1" aria-label="Meno ${esc(n)}" ${h ? '' : 'disabled'}>−</button><b>${h}</b><button data-att="${id}" data-d="1" aria-label="Più ${esc(n)}">+</button></div></li>`; }).join('')}</ul>
  <p class="meta">Resta salvato solo su questo dispositivo.</p>`;
}

function vStandard() {
  const campi = [
    ['tipo', '"attivo" se hai le mani occupate, "passivo" se va da solo (forno, riposo, cottura lenta).'],
    ['durata', 'Secondi. Per i passivi è il timer.'],
    ['avvio, avvio_testo', 'Solo passivi: cosa fare per farlo partire e quanto ci vuole. Sotto il minuto non blocca il cuoco.'],
    ['dopo', 'Passaggi che devono essere finiti prima. Da qui nasce il parallelo.'],
    ['risorsa, temperatura', `L'attrezzo che il passaggio tiene occupato: ${ATTREZZI.map(([id]) => '"' + id + '"').join(', ')}. Il piano non lo usa per più cose di quanti ne hai.`],
    ['attrezzi', 'Elenco di attrezzi che servono ma non restano occupati (es. ["minipimer"]): l\'app avvisa se non li hai.'],
    ['tecnica', 'Id della tecnica in libreria, con punti per le famiglie (es. "pulizia.crostacei.mazzancolla"), oppure un elenco se il passaggio ne usa più di una (es. ["pulizia.molluschi.seppia", "taglio.molluschi.seppia"]). Una tecnica ha: nome, attrezzo, come (passaggi), perche, errori, sicurezza, fonte {titolo, sito, url}.'],
    ['controlli', 'Promemoria durante un passivo: "ogni" N secondi o "a" un certo secondo.'],
    ['anticipabile', 'Quante ore prima si può fare e come conservarlo.'],
    ['ingredienti', 'Gli id degli ingredienti usati: la guida mostra le quantità per le porzioni scelte.']
  ];
  $('#main').innerHTML = `
  <h1>Lo standard ricetta-guidata/0.3</h1>
  <p class="lead">Ogni ricetta si può scambiare con <a href="https://schema.org/Recipe" target="_blank" rel="noopener noreferrer">schema.org/Recipe</a>, il formato che usano i siti di ricette e i motori di ricerca. «Copia come schema.org» produce un JSON-LD valido: titolo → <code>name</code>, porzioni → <code>recipeYield</code>, ingredienti → <code>recipeIngredient</code>, passaggi → <code>recipeInstructions</code> (HowToStep), durata → <code>totalTime</code>, portata → <code>recipeCategory</code>, diete → <code>suitableForDiet</code>, calorie → <code>nutrition.calories</code>, attrezzi → <code>tool</code>, fonte → <code>isBasedOn</code>. I dati che schema.org non prevede (tipo attivo o passivo, dipendenze, attrezzo occupato, tecniche) viaggiano nella proprietà <code>ricettaGuidata</code>, così all'importazione non si perde nulla. All'inverso, una ricetta schema.org qualsiasi si importa: tipo e durata dei passaggi vengono stimati e vanno controllati.</p>
  <p class="lead">Ingredienti in <code>g</code>, <code>ml</code> o <code>pz</code>; durate in secondi. A livello di ricetta, oltre a titolo, porzioni e ingredienti, c'è <code>diete</code>: un elenco con "vegano", "vegetariano", "pescetariano" (vegano vale anche come vegetariano, vegetariano come pescetariano), e <code>allergeni</code>: l'elenco dei 14 allergeni di legge presenti (${ALL_ID.map(a => '"' + a + '"').join(', ')}). Un elenco vuoto vuol dire «nessuno». C'è <code>riscaldabile</code>, se tutta la ricetta si può preparare prima e riscaldare: <code>{"risorsa": "forno", "durata": 600, "temperatura": 180}</code> (risorsa forno, fornello o microonde). C'è anche <code>kcal</code>: le calorie stimate per porzione, contando solo quello che si mangia (non il sale della crosta, non il latte scartato). Si dichiarano a mano, perché dagli ingredienti non si può dedurre con sicurezza.</p>
  <p class="lead">Ogni ricetta è un file JSON. Il testo resta leggibile, ma ogni passaggio dice anche al programma se tiene occupate le mani, quanto dura, da cosa dipende e quale tecnica usa.</p>
  <h2>Sotto-ricette</h2>
  <p class="lead">Quando un piatto è fatto di più preparazioni (la besciamella nella polenta pasticciata), ognuna è una ricetta a sé e il piatto la richiama: <code>"sottoricette": [{"id": "besciamella", "dose": 1}]</code>. <code>dose</code> dice quante volte serve la ricetta così com'è scritta. Il passaggio che la usa ne mette l'id in <code>dopo</code>. Due campi facoltativi: <code>dopo</code>, i passaggi del piatto che vengono prima (i gusci vanno tolti prima di fare il brodo), e <code>forniti</code>, gli ingredienti che arrivano già dal piatto e non vanno comprati. Una ricetta con <code>anticipabile</code> (<code>{"ore": 24, "come": "In frigo"}</code>) si può fare tutta prima. Piano, spesa e guida uniscono tutto da soli; in schema.org ogni sotto-ricetta diventa una <code>HowToSection</code>.</p>
  <table class="stack"><thead><tr><th>Campo del passaggio</th><th>A cosa serve</th></tr></thead><tbody>${campi.map(([a, b]) => `<tr><td><code>${a}</code></td><td>${b}</td></tr>`).join('')}</tbody></table>
  <h2>Le ricette in formato standard</h2>
  ${ricette().map((r, i) => `<details><summary>${esc(r.titolo)}</summary><button class="pri sm" data-cop="${i}">Copia</button> <button class="sm" data-copso="${i}">Copia come schema.org</button> <span id="cm${i}" role="status"></span><textarea id="ct${i}" class="hid" readonly></textarea><pre>${esc(JSON.stringify(daCopiare(r.id), null, 2))}</pre></details>`).join('')}
  <h2>Tecniche nella libreria</h2>
  <p class="lead">Ogni tecnica ha un riassunto e il link a una fonte da cui approfondire. Le voci «da verificare» non sono ancora state riviste. Se una ricetta usa una tecnica che manca, l'app mostra quella della famiglia: per «pulizia.molluschi.polpo» cerca «pulizia.molluschi».</p>
  <ul class="tecl">${Object.values(LIB.tecniche).map(t => `<li><b>${esc(t.nome)}</b>${t.stato === 'bozza' ? ' <span class="b ant">da verificare</span>' : ''}<small><code>${esc(t.id)}</code> · ${esc(t.attrezzo || '')}</small>${fonteHtml(t)}</li>`).join('')}</ul>`;
}

// Un passaggio può avere una tecnica ("tecnica": "id") o più ("tecnica": ["id1", "id2"]).
// Se il passaggio non indica tecniche, le cerca da solo: parole dell'azione (es. "pulisci")
// e dell'ingrediente (es. "seppie") nel titolo, nel testo e negli ingredienti del passaggio.
const tecAuto = new WeakMap();
function tecnicheAuto(p, r) {
  if (tecAuto.has(p)) return tecAuto.get(p);
  const nomi = (p.ingredienti || []).map(id => r?.ingredienti?.find(i => i.id === id)?.nome || '').join(' ');
  // l'azione si cerca solo nel testo del passaggio ("Baccalà ammollato" non vuol dire "ammolla il baccalà");
  // l'ingrediente anche nei nomi degli ingredienti del passaggio
  const azione = [p.titolo, p.testo, p.avvio_testo].join(' ').toLowerCase();
  const tutto = azione + ' ' + nomi.toLowerCase();
  const trovate = Object.values(LIB.tecniche).filter(t => t.riconosci && (t.riconosci.azioni || []).some(a => azione.includes(a)) && (!(t.riconosci.ingredienti || []).length || t.riconosci.ingredienti.some(i => tutto.includes(i)))).map(t => t.id);
  tecAuto.set(p, trovate);
  return trovate;
}
const tecnicheDi = (p, r) => {
  const scritte = (Array.isArray(p.tecnica) ? p.tecnica : [p.tecnica]).filter(t => typeof t === 'string' && t);
  return scritte.length ? scritte : tecnicheAuto(p, r);
};
// Cerca la tecnica; se manca quella specifica (es. pulizia.molluschi.seppia) prova la famiglia (pulizia.molluschi).
function tecnica(id) {
  if (!id) return null;
  const parti = String(id).split('.');
  while (parti.length) { const t = LIB.tecniche[parti.join('.')]; if (t) return t; parti.pop(); }
  return null;
}
const urlSicuro = u => typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u);
function fonteHtml(t) {
  const f = t.fonte;
  return f && urlSicuro(f.url) ? `<p class="src">Fonte: <a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer">${esc(f.titolo || f.url)}</a>${f.sito ? ' · ' + esc(f.sito) : ''}</p>` : '';
}
// compatta: versione per il Piano, con il link alla fonte già visibile nella riga chiusa
function tecnicaHtml(id, aperta, compatta) {
  const t = tecnica(id);
  if (!t) return id ? `<p class="meta">Tecnica «${esc(id)}» non ancora in libreria.</p>` : '';
  const link = compatta && t.fonte && urlSicuro(t.fonte.url) ? ` · <a href="${esc(t.fonte.url)}" target="_blank" rel="noopener noreferrer">fonte</a>` : '';
  return `<details class="tec${compatta ? ' mini' : ''}" ${aperta ? 'open' : ''}><summary>Tecnica: ${esc(t.nome)}${link}${t.stato === 'bozza' && !compatta ? ' <span class="b ant">da verificare</span>' : ''}</summary>
    <p><b>Attrezzo:</b> ${esc(t.attrezzo)}</p><ol>${(t.come || []).map(c => `<li>${esc(c)}</li>`).join('')}</ol>
    ${t.perche ? `<p><b>Perché:</b> ${esc(t.perche)}</p>` : ''}${t.errori?.length ? `<p><b>Da evitare:</b> ${t.errori.map(esc).join('; ')}.</p>` : ''}
    ${t.sicurezza ? `<p class="safe"><b>Sicurezza:</b> ${esc(t.sicurezza)}</p>` : ''}${fonteHtml(t)}</details>`;
}
function validaTecnica(t) {
  const err = [], n = `Tecnica "${t?.id || '?'}"`;
  if (!t || typeof t !== 'object') return ['Tecnica non valida.'];
  if (typeof t.id !== 'string' || !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(t.id)) err.push(`${n}: "id" in minuscolo, con punti per le famiglie (es. "pulizia.molluschi.seppia").`);
  if (!t.nome) err.push(`${n}: manca "nome".`);
  if (!Array.isArray(t.come) || !t.come.length) err.push(`${n}: "come" deve essere un elenco di passaggi.`);
  if (t.fonte && !urlSicuro(t.fonte.url)) err.push(`${n}: la fonte deve avere un indirizzo che inizia con https://.`);
  return err;
}
function caricaTecnicheImportate() { for (const t of S.tecnicheImportate || []) if (!LIB.baseTec.has(t.id)) LIB.tecniche[t.id] = { ...t, stato: 'bozza' }; }
const porzSes = id => S.sessione?.ricette.find(y => y.id === id)?.porzioni;
function ingHtml(x) {
  const ses = S.sessione, por = ses.ricette.find(y => y.id === x.r.id)?.porzioni || x.r.porzioni;
  const l = (x.p.ingredienti || []).map(id => ing(x.r, id)).filter(Boolean);
  if (!l.length) return '';
  return `<ul class="ing">${l.map(i => `<li><b>${qta(i.q * por / x.r.porzioni, i.u)}</b> ${esc(i.nome)}${i.casa && por === x.r.porzioni ? ` <small>(${esc(i.casa)})</small>` : ''}${i.opzionale ? ' <small>(facoltativo)</small>' : ''}</li>`).join('')}</ul>`;
}

// Avanzamento di ogni piatto, pesato sulla durata dei passaggi (un timer di 40 minuti conta più di un gesto di 1).
function progresso(lista) {
  const per = {}, now = Date.now();
  for (const x of lista) {
    const st = S.sessione.passi[x.k], p = per[x.r.id] ||= { r: x.r, tot: 0, fatto: 0, n: 0, nf: 0 };
    p.tot += x.dur; p.n++;
    if (st.stato === 'fatto') { p.fatto += x.dur; p.nf++; }
    else if (st.stato === 'in corso') {
      const dur = x.tipo === 'passivo' && st.scade ? (st.scade - st.inizio) / 1000 : x.dur;
      p.fatto += x.dur * Math.min(0.95, Math.max(0, (now - st.inizio) / 1000 / dur));
    }
  }
  return Object.values(per).map(p => ({ ...p, perc: p.tot ? Math.round(p.fatto / p.tot * 100) : 0 }));
}
// Decide cosa mostrare adesso nella scheda Cucina.
function statoCucina() {
  const ses = S.sessione, now = Date.now();
  const R = ripianifica();
  const perK = Object.fromEntries(R.lista.map(x => [x.k, x]));
  const timer = R.lista.filter(x => x.tipo === 'passivo' && ses.passi[x.k].stato === 'in corso');
  const attivo = R.lista.find(x => x.tipo === 'attivo' && ses.passi[x.k].stato === 'in corso');
  const prossimi = R.daFare.map(x => ({ x, s: R.out[x.k].s * 1000 })).sort((a, b) => a.s - b.s);
  let adesso = null, modo = 'attesa';
  if (attivo) { adesso = attivo; modo = 'attivo'; }
  else if (prossimi.length && prossimi[0].s <= now + 15000) { adesso = prossimi[0].x; modo = adesso.tipo === 'attivo' ? 'attivo' : 'avvia'; }
  const finito = R.lista.every(x => ses.passi[x.k].stato === 'fatto');
  return { R, perK, timer, adesso, modo, prossimi, finito };
}

function vCucina() {
  if (!S.sessione) { schermo(false); $('#main').innerHTML = `<h1>Cucina</h1><p class="lead">Nessuna cottura in corso. Apri un <a href="#menu">menu</a> e premi «Inizia a cucinare».</p>`; return; }
  const C = statoCucina(), ses = S.sessione;
  if (C.modo === 'attivo' && ses.passi[C.adesso.k].stato === 'da fare') { ses.passi[C.adesso.k].stato = 'in corso'; ses.passi[C.adesso.k].inizio = Date.now(); salva(); }
  chiaveAdesso = (C.adesso ? C.adesso.k + C.modo : 'attesa') + '|' + C.timer.map(x => x.k).join(',') + '|' + avvisi.length;
  schermo(C.modo === 'attivo' || C.modo === 'avvia');
  const x = C.adesso;
  const timers = C.timer.map(t => { const st = ses.passi[t.k]; return `
    <div class="timer" style="--c:${colore(t.r.id)}"><div class="ring" data-pb="${esc(t.k)}" style="--p:0"><strong data-cd="${esc(t.k)}">${conta((st.scade - Date.now()) / 1000)}</strong></div>
    <div class="tinfo"><small>${doveHtml(t.p, t.r, porzSes(t.r.id))}</small><b>${esc(t.p.titolo)}</b>
    <div class="tb"><button data-piu="${esc(t.k)}">+5 min</button><button data-fine="${esc(t.k)}">Finito</button></div></div></div>`; }).join('');
  let corpo;
  if (C.finito) corpo = `<section class="now done"><h2>Tutto pronto</h2><p>Buon appetito.</p><button class="pri big" id="chiudi">Chiudi la sessione</button></section>`;
  else if (x && C.modo === 'attivo') corpo = `<section class="now" style="--c:${colore(x.r.id)}"><p class="who">Adesso · ${doveHtml(x.p, x.r, porzSes(x.r.id))}</p><h2>${esc(x.p.titolo)}</h2><p class="txt">${esc(x.p.testo)}</p>${ingHtml(x)}${tecnicheDi(x.p, x.r).map((t, i) => tecnicaHtml(t, i === 0)).join('')}<p class="meta">Circa ${durata(x.dur)}</p><button class="pri big" data-fatto="${esc(x.k)}">Fatto</button></section>`;
  else if (x && C.modo === 'avvia') corpo = `<section class="now" style="--c:${colore(x.r.id)}"><p class="who">Adesso · ${doveHtml(x.p, x.r, porzSes(x.r.id))}</p><h2>${esc(x.p.titolo)}</h2><p class="txt">${esc(x.p.avvio_testo || '')}</p>${ingHtml(x)}${tecnicheDi(x.p, x.r).map(t => tecnicaHtml(t, false)).join('')}<p class="meta">${esc(x.p.testo || '')}</p><button class="pri big" data-avvia="${esc(x.k)}">Avvia il timer · ${durata(x.dur)}</button></section>`;
  else { const n = C.prossimi[0]; corpo = `<section class="now wait"><p class="who">In attesa</p>${n ? `<h2>Prossimo: ${esc(n.x.p.titolo)}</h2><p class="txt">${esc(doveTesto(n.x.p, n.x.r))} · tra <b data-next="${n.s}">${conta((n.s - Date.now()) / 1000)}</b></p>` : '<h2>Aspetta che finiscano i timer</h2>'}<p class="meta">Puoi appoggiare il telefono. In questa versione web gli avvisi suonano solo se l'app è aperta e lo schermo è acceso: nell'APK suoneranno anche a telefono bloccato.</p></section>`; }
  const lista = C.prossimi.filter(p => p.x !== x).slice(0, 6);
  const menu = S.menu.find(m => m.id === ses.menu);
  const fatti = C.R.lista.filter(y => ses.passi[y.k].stato === 'fatto').sort((a, b) => ses.passi[a.k].fine - ses.passi[b.k].fine);
  $('#main').innerHTML = `
  <div class="bar-top"><span>${menu ? `<b>${esc(menu.nome)}</b> · ` : ''}<span id="wl"></span></span><button class="link" id="termina">Termina</button></div>
  <section class="prog" aria-label="Avanzamento dei piatti">${progresso(C.R.lista).map(p => `<div style="--c:${colore(p.r.id)}"><div class="ih"><b>${esc(p.r.titolo)}</b><span data-pp="${esc(p.r.id)}">${p.perc}%</span></div><div class="occ"><i data-pbar="${esc(p.r.id)}" style="width:${p.perc}%"></i></div><small>${p.nf} di ${p.n} passaggi fatti</small></div>`).join('')}</section>
  ${avvisi.map((a, i) => `<div class="toast" style="--c:${a.c}"><span><b>${esc(a.t)}</b> ${esc(a.m)}</span><button data-ok="${i}">OK</button></div>`).join('')}
  ${timers ? `<div class="timers">${timers}</div>` : ''}
  ${corpo}
  ${lista.length ? `<h2 class="sm">Poi</h2><ol class="seq">${lista.map(p => `<li style="--c:${colore(p.x.r.id)}"><time>${ora(p.s)}${giorno(p.s) ? `<small>${esc(giorno(p.s))}</small>` : ''}</time><span><b>${esc(p.x.p.titolo)}</b> · ${doveHtml(p.x.p, p.x.r, porzSes(p.x.r.id))} ${badge(p.x.p)}</span></li>`).join('')}</ol>` : ''}
  ${fatti.length ? `<h2 class="sm">Già fatti (${fatti.length})</h2><ol class="seq fatti">${fatti.map(y => `<li style="--c:${colore(y.r.id)}"><time>${ora(ses.passi[y.k].fine)}</time><span><b>✓ ${esc(y.p.titolo)}</b> · ${esc(doveTesto(y.p, y.r))} <button class="link sm" data-st="${esc(y.k)}" data-v="da fare">Annulla</button></span></li>`).join('')}</ol>` : ''}
  <details id="tutti" ${aperti.tutti ? 'open' : ''}><summary>Tutti i passaggi: cambia lo stato</summary>
    <ul class="stati">${C.R.lista.slice().sort((a, b) => ses.passi[a.k].ps - ses.passi[b.k].ps).map(y => { const st = ses.passi[y.k].stato; return `<li style="--c:${colore(y.r.id)}"><span><b>${esc(y.p.titolo)}</b><small>${esc(doveTesto(y.p, y.r))} · ${st}</small></span><span class="sb">${['da fare', 'in corso', 'fatto'].map(v => `<button data-st="${esc(y.k)}" data-v="${v}" ${v === st ? 'disabled aria-pressed="true"' : ''}>${v === 'da fare' ? 'Da fare' : v === 'in corso' ? 'In corso' : 'Fatto'}</button>`).join('')}</span></li>`; }).join('')}</ul>
    <p class="meta">«In corso» su un passaggio che va da solo fa ripartire il timer da adesso.</p>
  </details>`;
  aggiornaStatoSchermo();
  aggiornaConti();
}

function aggiornaConti() {
  const ses = S.sessione; if (!ses) return;
  const now = Date.now();
  document.querySelectorAll('[data-cd]').forEach(el => { const st = ses.passi[el.dataset.cd]; if (st) el.textContent = conta((st.scade - now) / 1000); });
  document.querySelectorAll('[data-pb]').forEach(el => { const st = ses.passi[el.dataset.pb]; if (st) el.style.setProperty('--p', Math.min(100, Math.max(0, (now - st.inizio) / (st.scade - st.inizio) * 100)).toFixed(1)); });
  document.querySelectorAll('[data-next]').forEach(el => { el.textContent = conta((+el.dataset.next - now) / 1000); });
  if (document.querySelector('[data-pp]')) for (const p of progresso(sessioneLista())) {
    const t = document.querySelector(`[data-pp="${CSS.escape(p.r.id)}"]`), b = document.querySelector(`[data-pbar="${CSS.escape(p.r.id)}"]`);
    if (t) t.textContent = p.perc + '%'; if (b) b.style.width = p.perc + '%';
  }
}

// Ogni secondo: timer scaduti, controlli, cambio del passaggio da fare.
function tick() {
  const ses = S?.sessione; if (!ses) return;
  const now = Date.now(); let cambio = false;
  for (const x of sessioneLista()) {
    const st = ses.passi[x.k];
    if (!st || st.stato !== 'in corso' || x.tipo !== 'passivo') continue;
    const trascorso = (now - st.inizio) / 1000;
    st.cf ||= [];
    let ultimo = null;
    (x.p.controlli || []).forEach((c, i) => {
      const tempi = c.a != null ? [c.a] : Array.from({ length: Math.floor((x.dur - 1) / c.ogni) }, (_, j) => (j + 1) * c.ogni);
      for (const t of tempi) { const id = i + '@' + t; if (trascorso >= t && trascorso < t + 120 && !st.cf.includes(id)) { st.cf.push(id); ultimo = c.testo; } else if (trascorso >= t + 120 && !st.cf.includes(id)) st.cf.push(id); }
    });
    if (ultimo && now < st.scade) { avvisi.push({ t: doveTesto(x.p, x.r) + ':', m: ultimo, c: colore(x.r.id) }); suona(1, 660); cambio = true; }
    if (now >= st.scade) { st.stato = 'fatto'; st.fine = st.scade; avvisi.push({ t: doveTesto(x.p, x.r) + ':', m: x.p.titolo + ' è finito.', c: colore(x.r.id) }); suona(3); cambio = true; }
  }
  if (cambio) salva();
  if (vista() === 'cucina') {
    const C = statoCucina();
    const k = (C.adesso ? C.adesso.k + C.modo : 'attesa') + '|' + C.timer.map(x => x.k).join(',') + '|' + avvisi.length;
    if (cambio || k !== chiaveAdesso) { const nuovo = (C.adesso ? C.adesso.k + C.modo : 'attesa') !== chiaveAdesso.split('|')[0]; if (nuovo && C.adesso) suona(1, 990); vCucina(); if (nuovo) scrollTo(0, 0); }
    else aggiornaConti();
  } else if (cambio) nav();
}

// ---------- eventi ----------
document.addEventListener('click', e => {
  const card = e.target.closest('.card[data-card]');
  const lp = e.target.closest('[data-prep]'), la = e.target.closest('[data-apri]');
  if (lp) { e.preventDefault(); apriPrep(lp.dataset.in, lp.dataset.prep, +lp.dataset.pers || 0); return; }
  if (la) { apriRicetta(la.dataset.apri); return; }
  if (card && !e.target.closest('button, a, input, select, details, label')) { apriRicetta(card.dataset.card); return; }
  const b = e.target.closest('button'); if (!b) return;
  const d = b.dataset, ses = S.sessione;
  const M = menuAtt();
  if (d.pzd && M) { cambiaPausa(M, +d.u, pausaDi(M, +d.u) + +d.pzd); return; }
  if (d.mrisc && M) { M.riscalda = { ...(M.riscalda || {}), [d.mrisc]: !M.riscalda?.[d.mrisc] }; salva(); vMenu(); return; }
  if (d.por) { const r = ricetta(d.por); const n = Math.max(1, (S.sel[r.id] || r.porzioni) + +d.d); if (S.sel[r.id]) S.sel[r.id] = n; else S.porz = { ...(S.porz || {}), [r.id]: n }; salva(); vRicette(); }
  else if (d.mostra) { S.mostra = { ...(S.mostra || {}), [d.mostra]: !S.mostra?.[d.mostra] }; salva(); vRicette(); }
  else if (d.fg) {
    const f = filtri();
    if (d.fg === 'tempo') f.tempo = f.tempo === +d.fv ? 0 : +d.fv;
    else if (['diete', 'allergeni', 'portate'].includes(d.fg)) f[d.fg] = f[d.fg].includes(d.fv) ? f[d.fg].filter(x => x !== d.fv) : [...f[d.fg], d.fv];
    S.filtri = f; salva(); vRicette();
  }
  else if (b.id === 'azzera') { e.preventDefault(); S.filtri = {}; salva(); vRicette(); }
  else if (d.selb) { const r = ricetta(d.selb); if (r) { if (S.sel[r.id]) delete S.sel[r.id]; else S.sel[r.id] = S.porz?.[r.id] || r.porzioni; salva(); vRicette(); } }
  else if (b.id === 'apriCrea') { creaAperto = true; vRicette(); $('#nNome')?.focus(); }
  else if (b.id === 'annullaCrea') { creaAperto = false; vRicette(); }
  else if (b.id === 'creaMenu') {
    const rs = Object.entries(S.sel).map(([id, porzioni]) => ({ id, porzioni }));
    nuovoMenu({ nome: $('#nNome').value, data: $('#nData').value, ora: $('#nOra').value, usaEGetta: $('#nUeg').checked, ricette: rs });
    S.sel = {}; creaAperto = false; S.sottoMenu = 'piano'; salva(); location.hash = 'menu'; mostra(); scrollTo(0, 0);
  }
  else if (b.id === 'aggiungiMenu' && M) {
    for (const [id, porzioni] of Object.entries(S.sel)) { const g = M.ricette.find(x => x.id === id); if (g) g.porzioni = porzioni; else M.ricette.push({ id, porzioni }); }
    S.sel = {}; salva(); location.hash = 'menu'; mostra(); scrollTo(0, 0);
  }
  else if (d.loc && M) { b.disabled = true; (d.loc === 'invitati' ? locandinaInvitati(M) : locandinaProgramma(M)).then(c => mostraLocandina(c, d.loc === 'invitati' ? `Menu · ${M.nome}` : `Programma · ${M.nome}`)).finally(() => { b.disabled = false; }); }
  else if (d.mapri) { S.menuAttivo = d.mapri; menuDaEliminare = null; salva(); vMenu(); scrollTo(0, 0); }
  else if (d.mpor && M) { const x = M.ricette.find(y => y.id === d.mpor); if (x) x.porzioni = Math.max(1, x.porzioni + +d.d); salva(); vMenu(); }
  else if (d.mrim && M) { M.ricette = M.ricette.filter(y => y.id !== d.mrim); salva(); vMenu(); }
  else if (d.sotto) { S.sottoMenu = d.sotto; salva(); vMenu(); }
  else if (b.id === 'avvia' && M) avviaSessione(calcolaPiano(M), M);
  else if (b.id === 'vaiCucina') { location.hash = 'cucina'; }
  else if (b.id === 'copia' && M) { const txt = Object.values(vociSpesa(M)).filter(v => !M.spesaOk[v.k]).map(v => `- ${v.nome}: ${v.q > 0 ? qta(v.q, v.u) : 'q.b.'}`).join('\n') || 'Hai già tutto.'; copia(txt, '#copMsg', '#copTxt'); }
  else if (d.mchiedi) { menuDaEliminare = d.mchiedi; vMenu(); }
  else if (d.mno) { menuDaEliminare = null; vMenu(); }
  else if (d.mdel) {
    const m = S.menu.find(x => x.id === d.mdel); if (!m) return;
    if (S.sessione?.menu === m.id) S.sessione = null;
    S.menu = S.menu.filter(x => x !== m); if (S.menuAttivo === m.id) S.menuAttivo = S.menu[0]?.id || null;
    menuDaEliminare = null; salva(); nav(); vMenu();
  }
  else if (b.id === 'eliminaMenu' && M) {
    if (!b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tocca di nuovo per eliminare «' + M.nome + '»'; return; }
    if (S.sessione?.menu === M.id) S.sessione = null;
    S.menu = S.menu.filter(m => m !== M); S.menuAttivo = S.menu[0]?.id || null; salva(); nav(); vMenu();
  }
  else if (d.rim) { S.importate = S.importate.filter(r => r.id !== d.rim); delete S.sel[d.rim]; salva(); vRicette(); }
  else if (b.id === 'impBtn') importa();
  else if (d.imptab) { S.impTab = d.imptab; salva(); vRicette(); }
  else if (b.id === 'webBtn') importaDaSito();
  else if (b.id === 'webTxtBtn') importaTestoConClaude();
  else if (b.id === 'fotoBtn') importaDaFoto();
  else if (b.id === 'copiaPrompt') copia(PROMPT_CHAT, '#cpMsg', '#cpTxt');
  else if (b.id === 'copiaBm') copia(BOOKMARKLET, '#bmMsg', '#bmTxt');
  else if (d.copso != null) { const r = ricette()[+d.copso]; copia(JSON.stringify(aSchemaOrg(r), null, 2), '#cm' + d.copso, '#ct' + d.copso); }
  else if (d.cop != null) { const r = ricette()[+d.cop]; copia(JSON.stringify(daCopiare(r.id), null, 2), '#cm' + d.cop, '#ct' + d.cop); }
  else if (d.fatto) { sbloccaAudio(); const st = ses.passi[d.fatto]; st.stato = 'fatto'; st.fine = Date.now(); salva(); vCucina(); scrollTo(0, 0); }
  else if (d.avvia) { sbloccaAudio(); const x = sessioneLista().find(y => y.k === d.avvia); const st = ses.passi[d.avvia]; st.stato = 'in corso'; st.inizio = Date.now(); st.scade = Date.now() + x.dur * 1000; st.cf = []; salva(); vCucina(); scrollTo(0, 0); }
  else if (d.piu) { ses.passi[d.piu].scade += 300000; salva(); aggiornaConti(); }
  else if (d.fine) { const st = ses.passi[d.fine]; st.stato = 'fatto'; st.fine = Date.now(); salva(); vCucina(); }
  else if (d.ok != null) { avvisi.splice(+d.ok, 1); vCucina(); }
  else if (d.st) { sbloccaAudio(); cambiaStato(d.st, d.v); }
  else if (d.att) { S.attrezzi[d.att] = Math.min(9, Math.max(0, (S.attrezzi[d.att] || 0) + +d.d)); applicaAttrezzi(); salva(); vista() === 'attrezzi' ? vAttrezzi() : vMenu(); }
  else if (b.id === 'termina' || b.id === 'chiudi') {
    if (b.id !== 'chiudi' && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Tocca di nuovo per terminare'; return; }
    // un menu usa e getta sparisce quando chiudi la cottura
    const m = S.menu.find(x => x.id === S.sessione?.menu);
    S.sessione = null; avvisi = [];
    if (m?.usaEGetta) { S.menu = S.menu.filter(x => x !== m); if (S.menuAttivo === m.id) S.menuAttivo = S.menu[0]?.id || null; }
    salva(); schermo(false); location.hash = 'menu'; mostra();
  }
});
document.addEventListener('change', e => {
  const t = e.target, d = t.dataset;
  const M = menuAtt();
  if (d.sel) { const r = ricetta(d.sel); if (t.checked) S.sel[r.id] = S.porz?.[r.id] || r.porzioni; else delete S.sel[r.id]; salva(); vRicette(); }
  else if (t.id === 'nUeg') { for (const i of ['nNome', 'nData', 'nOra']) $('#' + i).disabled = t.checked; }
  else if (!M) return;
  else if (d.ant) { M.anticipo[d.ant] = t.checked; salva(); vMenu(); }
  else if (d.mcorso) { const g = M.ricette.find(x => x.id === d.mcorso); if (g && USCITA[t.value] != null) { g.corso = t.value; salva(); vMenu(); } }
  else if (d.pausa) { const v = Math.round(+t.value); if (Number.isFinite(v)) { M.pause = { ...(M.pause || {}), [d.pausa]: Math.min(180, Math.max(0, v)) }; salva(); vMenu(); } }
  else if (d.sp) { M.spesaOk[d.sp] = t.checked; salva(); t.closest('li').classList.toggle('ok', t.checked); }
  else if (t.name === 'modo') { M.modo = t.value; salva(); vMenu(); }
  else if (t.name === 'vtl') { S.vistaTl = t.value; salva(); vMenu(); }
  else if (t.id === 'target' || t.id === 'mOra') { M.ora = t.value || '20:00'; salva(); vMenu(); }
  else if (t.id === 'targetData') { M.data = t.value; salva(); vMenu(); }
  else if (t.id === 'mData') { M.data = t.value; M.modo = t.value ? 'target' : 'ora'; if (t.value) M.usaEGetta = false; salva(); vMenu(); }
  else if (t.id === 'mNome') { M.nome = t.value.trim().slice(0, 60) || M.nome; salva(); vMenu(); }
  else if (t.id === 'mUeg') { M.usaEGetta = t.checked; salva(); vMenu(); }
});
function importa() {
  const msg = $('#impMsg');
  let dati;
  try { dati = JSON.parse($('#impTxt').value); } catch (e) { msg.innerHTML = '<p class="warn">Il testo non è JSON valido.</p>'; return; }
  // una ricetta schema.org (JSON-LD) diventa una proposta da confermare
  const so = !dati?.standard && trovaRecipe(dati);
  if (so) { const r = daSchemaOrg(so); if (r && r.passaggi.length) { msg.innerHTML = ''; apriProposta(r, 'da schema.org', !so.ricettaGuidata); return; } }
  const elenco = Array.isArray(dati) ? dati : dati && Array.isArray(dati.ricette) ? dati.ricette : dati && dati.tecniche ? [] : [dati];
  const errori = [], ok = [], okTec = [];
  for (const t of (dati && !Array.isArray(dati) && Array.isArray(dati.tecniche)) ? dati.tecniche : []) {
    const err = validaTecnica(t);
    if (LIB.baseTec.has(t?.id)) err.push(`La tecnica "${t.id}" è già nella libreria di base.`);
    if (err.length) errori.push(err.map(esc).join(' ')); else okTec.push(t);
  }
  S.tecnicheImportate ||= [];
  for (const t of okTec) { S.tecnicheImportate = S.tecnicheImportate.filter(x => x.id !== t.id); S.tecnicheImportate.push(t); }
  caricaTecnicheImportate();
  const trovaQui = id => elenco.find(x => x?.id === id) || grezza(id), citate = new Set(elenco.flatMap(x => (Array.isArray(x?.sottoricette) ? x.sottoricette : []).map(y => y?.id)));
  for (const r of elenco) {
    // una sotto-ricetta che c'è già tra quelle di base arriva insieme al piatto: si usa quella di base
    if (citate.has(r?.id) && LIB.base.some(b => b.id === r.id)) continue;
    const err = valida(r, trovaQui);
    if (LIB.base.some(b => b.id === r?.id)) err.push(`L'id "${r.id}" è già usato da una ricetta di base.`);
    if (err.length) errori.push(`<b>${esc(r?.titolo || r?.id || 'Ricetta')}</b>: ${err.map(esc).join(' ')}`); else ok.push(r);
  }
  // un piatto non si importa se una sua sotto-ricetta è stata scartata
  for (let n = -1; n !== ok.length;) { n = ok.length; for (const r of [...ok]) { const m = (r.sottoricette || []).find(x => !ok.some(y => y.id === x.id) && !grezza(x.id)); if (m) { ok.splice(ok.indexOf(r), 1); errori.push(`<b>${esc(r.titolo)}</b>: la sotto-ricetta "${esc(m.id)}" non è valida.`); } } }
  for (const r of ok) { S.importate = S.importate.filter(x => x.id !== r.id); S.importate.push(r); }
  salva();
  if (ok.length || okTec.length) { vRicette(); $('#impMsg').innerHTML = `<p class="okm">Importate: ${[...ok.map(r => esc(r.titolo)), ...okTec.map(t => 'tecnica «' + esc(t.nome) + '»')].join(', ')}.</p>${errori.length ? `<p class="warn">${errori.join('<br>')}</p>` : ''}`; }
  else msg.innerHTML = `<p class="warn">${errori.join('<br>')}</p>`;
}
addEventListener('hashchange', mostra);
document.addEventListener('toggle', e => { if (e.target.id) aperti[e.target.id] = e.target.open; }, true);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { wl = null; tick(); if (vista() === 'cucina') vCucina(); } });

// ---------- avvio ----------
async function start(d) {
  S = d && d.v === 1 ? d : carica();
  try {
    const [tec, ...rs] = await Promise.all(['tecniche.json', ...FILE].map(f => fetch(f, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(f); return r.json(); })));
    LIB.tecniche = Object.fromEntries(tec.tecniche.map(t => [t.id, t]));
    LIB.baseTec = new Set(Object.keys(LIB.tecniche));
    LIB.base = rs;
  } catch (e) { $('#main').innerHTML = `<p class="warn">Non riesco a caricare le ricette (${esc(e.message)}).</p>`; return; }
  if (!Array.isArray(S.menu)) {
    // dati della versione precedente (una sola selezione globale): diventano il primo menu
    S.menu = [];
    const rs = Object.entries(S.sel || {}).map(([id, porzioni]) => ({ id, porzioni }));
    if (rs.length) {
      const m = nuovoMenu({ nome: 'Il mio primo menu', data: S.modo === 'target' ? S.targetData : '', ora: S.target, ricette: rs });
      m.modo = S.modo === 'target' ? 'target' : 'ora'; m.anticipo = S.anticipo || {}; m.spesaOk = S.spesaOk || {};
      if (S.sessione) S.sessione.menu = m.id;
    }
    for (const k of ['anticipo', 'modo', 'target', 'targetData', 'spesaOk']) delete S[k];
    S.sel = {}; S.init = true;
  }
  if (!S.init) { nuovoMenu({ nome: 'Menu di prova', ricette: LIB.base.filter(r => corsoDi(r) !== 'altro').map(r => ({ id: r.id, porzioni: r.porzioni })) }); S.sel = {}; S.init = true; }
  // preparazioni segnate «fatte prima» quando non erano ancora ricette a sé
  const VECCHIE = { 'polenta-pasticciata:ragu': 'ragu-di-carne', 'polenta-pasticciata:besciamella': 'besciamella', 'crostini-polenta-baccala:polenta': 'polenta', 'crostini-polenta-baccala:manteca': 'baccala-mantecato', 'risotto-seppie-mazzancolle:brodo': 'brodo-di-crostacei' };
  for (const m of S.menu) for (const [k, sid] of Object.entries(VECCHIE)) if (m.anticipo && k in m.anticipo) { if (m.anticipo[k]) m.anticipo[chiaveSotto(k.split(':')[0], sid)] = true; delete m.anticipo[k]; }
  applicaAttrezzi(); caricaTecnicheImportate(); salva();
  H?.snapshot(() => S);
  if (!importaDaIndirizzo()) mostra();
  setInterval(tick, 1000);
}
// ---------- servizio: trascinamento delle portate e regolazione della pausa ----------
document.addEventListener('keydown', e => {
  const M = menuAtt(); if (!M) return;
  const g = e.target.closest?.('[data-grip]'), v = e.target.closest?.('[data-pzv]');
  if (g && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault(); const u = +g.dataset.grip, i = servizio(M).findIndex(x => x.u === u);
    spostaUscita(M, u, i + (e.key === 'ArrowUp' ? -1 : 1));
    requestAnimationFrame(() => document.querySelector(`[data-grip="${u}"]`)?.focus());
  } else if (v && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault(); const u = +v.dataset.pzv;
    cambiaPausa(M, u, pausaDi(M, u) + (e.key === 'ArrowUp' ? 5 : -5));
    requestAnimationFrame(() => document.querySelector(`[data-pzv="${u}"]`)?.focus());
  }
});
// rotella sopra la pausa: ogni scatto 5 minuti (su = di più)
let accRotella = 0;
document.addEventListener('wheel', e => {
  const pz = e.target.closest?.('.pz'); const M = menuAtt(); if (!pz || !M) return;
  e.preventDefault(); accRotella += e.deltaY;
  if (Math.abs(accRotella) < 40) return;
  const u = +pz.dataset.pz, passo = accRotella < 0 ? 5 : -5; accRotella = 0;
  cambiaPausa(M, u, pausaDi(M, u) + passo);
}, { passive: false });
// trascinamento con dito o mouse: la maniglia sposta la portata, il numero della pausa
// cambia di 5 minuti ogni 18 pixel in verticale (su = di più)
let trasc = null;
document.addEventListener('pointerdown', e => {
  const M = menuAtt(); if (!M) return;
  const g = e.target.closest('[data-grip]'), v = e.target.closest('[data-pzv]');
  if (g) {
    const li = g.closest('li'), lista = li.parentElement;
    trasc = { tipo: 'portata', u: +g.dataset.grip, li, lista, y0: e.clientY, voci: [...lista.querySelectorAll(':scope > li[data-u]')] };
    lista.classList.add('drag'); li.classList.add('preso');
  } else if (e.target.closest('[data-dgrip]')) {
    const li = e.target.closest('li.dish'), lista = li.closest('.ml');
    trasc = { tipo: 'piatto', rid: li.dataset.rid, li, lista, y0: e.clientY };
    lista.classList.add('drag'); li.classList.add('preso');
  } else if (v) trasc = { tipo: 'pausa', u: +v.dataset.pzv, out: v, y0: e.clientY, v0: pausaDi(M, +v.dataset.pzv), val: pausaDi(M, +v.dataset.pzv) };
  else return;
  e.preventDefault(); e.target.setPointerCapture?.(e.pointerId);
});
document.addEventListener('pointermove', e => {
  if (!trasc) return;
  const dy = e.clientY - trasc.y0;
  if (trasc.tipo === 'portata') {
    trasc.li.style.transform = `translateY(${dy}px)`;
    const altre = trasc.voci.filter(x => x !== trasc.li);
    let i = altre.findIndex(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (i < 0) i = altre.length;
    trasc.dest = i;
    altre.forEach((x, j) => { x.classList.toggle('sopra', j === i); x.classList.toggle('sotto', i === altre.length && j === altre.length - 1); });
  } else if (trasc.tipo === 'piatto') {
    trasc.li.style.transform = `translateY(${dy}px)`;
    const y = e.clientY, gruppi = [...trasc.lista.querySelectorAll('li.grp')];
    // gruppo più vicino al dito, poi la posizione tra i suoi piatti
    let g = gruppi.find(x => { const r = x.getBoundingClientRect(); return y >= r.top && y <= r.bottom; });
    if (!g) g = gruppi.reduce((a, x) => { const r = x.getBoundingClientRect(), d = Math.min(Math.abs(y - r.top), Math.abs(y - r.bottom)); return !a || d < a.d ? { x, d } : a; }, null)?.x;
    const piatti = [...g.querySelectorAll('li.dish')].filter(x => x !== trasc.li);
    const prima = piatti.find(x => { const r = x.getBoundingClientRect(); return y < r.top + r.height / 2; });
    trasc.dest = { u: +g.dataset.u, prima: prima?.dataset.rid || null };
    trasc.lista.querySelectorAll('.sopra,.sotto,.qui').forEach(x => x.classList.remove('sopra', 'sotto', 'qui'));
    g.classList.add('qui');
    if (prima) prima.classList.add('sopra'); else if (piatti.length) piatti[piatti.length - 1].classList.add('sotto');
  } else {
    trasc.val = Math.min(180, Math.max(0, trasc.v0 - Math.round(dy / 18) * 5));
    trasc.out.textContent = trasc.val + ' min';
  }
});
const fineTrasc = () => {
  if (!trasc) return;
  const t = trasc, M = menuAtt(); trasc = null;
  if (!M) return;
  if (t.tipo === 'portata') { t.lista.classList.remove('drag'); if (t.dest != null) spostaUscita(M, t.u, t.dest); else vMenu(); }
  else if (t.tipo === 'piatto') { t.lista.classList.remove('drag'); if (t.dest) spostaPiatto(M, t.rid, t.dest.u, t.dest.prima); else vMenu(); }
  else if (t.val !== t.v0) cambiaPausa(M, t.u, t.val);
};
document.addEventListener('pointerup', fineTrasc);
document.addEventListener('pointercancel', fineTrasc);


// ---------- importazione: foto, sito web, schema.org ----------
const SITO = 'https://ducciogeronimi-design.github.io/cucina-guidata/';
let claudeSample = null; // funzione di Claude per leggere foto e testi (solo nell'app su Claude)
(async () => { try { claudeSample = await window.claude?.use?.('sample') || null; } catch (e) { claudeSample = null; } if (S && claudeSample && vista() === 'ricette' && !dettaglio) vRicette(); })();
const slug = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'ricetta';
const num = (v, min, max, def) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
const testo = (v, max) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const REPARTI = ['Frutta e verdura', 'Pesce', 'Carne', 'Latticini e uova', 'Pane e pasta', 'Dispensa', 'Spezie e aromi', 'Altro'];

// Rende sicura e coerente una ricetta arrivata da fuori (Claude, sito, JSON): tronca i testi,
// tiene solo valori ammessi, rinumera gli id e lascia solo dipendenze verso passaggi precedenti.
function normalizza(x, fonte) {
  if (!x || typeof x !== 'object') return null;
  if (x.ricetta && typeof x.ricetta === 'object') x = x.ricetta;
  const ing = (Array.isArray(x.ingredienti) ? x.ingredienti : []).slice(0, 80).map((i, k) => ({
    id: /^[a-z0-9_-]{1,80}$/i.test(i?.id) ? i.id : 'i' + (k + 1), nome: testo(i?.nome, 80) || 'Ingrediente', q: num(i?.q, 0, 100000, 0),
    u: ['g', 'ml', 'pz'].includes(i?.u) ? i.u : 'pz', ...(i?.opzionale ? { opzionale: true } : {}), reparto: REPARTI.includes(i?.reparto) ? i.reparto : 'Altro'
  }));
  const vistiI = new Set(); ing.forEach((i, k) => { if (vistiI.has(i.id)) i.id = 'i' + (k + 1) + 'b'; vistiI.add(i.id); });
  // sotto-ricette citate (gli id si riscrivono come quelli delle ricette)
  const refs = (Array.isArray(x.sottoricette) ? x.sottoricette : []).slice(0, 8).filter(q => typeof q?.id === 'string').map(q => ({ id: slug(q.id), dose: num(q.dose, 0.01, 100, 1), dopo: Array.isArray(q.dopo) ? q.dopo : [], forniti: Array.isArray(q.forniti) ? q.forniti.filter(f => typeof f === 'string') : [] }));
  const pas = [], vistiP = new Set();
  (Array.isArray(x.passaggi) ? x.passaggi : []).slice(0, 60).forEach((p, k) => {
    let id = /^[a-z0-9_-]{1,80}$/i.test(p?.id) ? p.id : 'p' + (k + 1); if (vistiP.has(id)) id = 'p' + (k + 1) + 'b';
    const tipo = p?.tipo === 'passivo' ? 'passivo' : 'attivo';
    const q = { id, titolo: testo(p?.titolo, 80) || testo(p?.testo, 60) || 'Passaggio ' + (k + 1), testo: testo(p?.testo, 800), tipo, durata: Math.round(num(p?.durata, 30, 86400, 300)) };
    if (tipo === 'passivo' && p?.avvio != null) q.avvio = Math.round(num(p.avvio, 0, 3600, 30));
    q.dopo = (Array.isArray(p?.dopo) ? p.dopo : []).map(d => vistiP.has(d) ? d : refs.some(y => y.id === slug(d)) ? slug(d) : null).filter(Boolean);
    if (NOME_ATT[p?.risorsa]) q.risorsa = p.risorsa;
    if (p?.temperatura != null && Number.isFinite(+p.temperatura)) q.temperatura = Math.round(num(p.temperatura, 30, 300, 180));
    const at = (Array.isArray(p?.attrezzi) ? p.attrezzi : []).filter(a => NOME_ATT[a]); if (at.length) q.attrezzi = at;
    const ii = (Array.isArray(p?.ingredienti) ? p.ingredienti : []).filter(i => vistiI.has(i)); if (ii.length) q.ingredienti = ii;
    if (typeof p?.tecnica === 'string' || (Array.isArray(p?.tecnica) && p.tecnica.length && p.tecnica.every(t => typeof t === 'string'))) q.tecnica = p.tecnica;
    if (p?.anticipabile && typeof p.anticipabile === 'object') q.anticipabile = { ore: num(p.anticipabile.ore, 0, 168, 1), come: testo(p.anticipabile.come, 200) };
    vistiP.add(id); pas.push(q);
  });
  const corso = (Array.isArray(x.tag) ? x.tag : []).map(t => String(t).toLowerCase()).find(t => USCITA[t] != null && t !== 'altro');
  const r = {
    standard: 'ricetta-guidata/0.3', id: slug(x.id || x.titolo), titolo: testo(x.titolo, 80) || 'Ricetta importata', descrizione: testo(x.descrizione, 300),
    porzioni: Math.round(num(x.porzioni, 1, 50, 4)), tag: corso ? [corso] : [],
    diete: (Array.isArray(x.diete) ? x.diete : []).filter(d => DIETE.includes(d)),
    ...(Array.isArray(x.allergeni) ? { allergeni: x.allergeni.filter(a => ALL_ID.includes(a)) } : {}),
    ...(x.kcal != null && num(x.kcal, 1, 9999, 0) ? { kcal: Math.round(num(x.kcal, 1, 9999, 0)) } : {}),
    ...(refs.length ? { sottoricette: refs.map(y => { const dopo = y.dopo.filter(d => vistiP.has(d)); return { id: y.id, dose: y.dose, ...(dopo.length ? { dopo } : {}), ...(y.forniti.length ? { forniti: y.forniti } : {}) }; }) } : {}),
    ...(x.anticipabile && typeof x.anticipabile === 'object' ? { anticipabile: { ore: num(x.anticipabile.ore, 0, 168, 1), come: testo(x.anticipabile.come, 200) } } : {}),
    ingredienti: ing, passaggi: pas,
    ...(riscDi(x) ? { riscaldabile: riscDi(x) } : {})
  };
  const f = urlSicuro(fonte) ? fonte : urlSicuro(x.fonte) ? x.fonte : null;
  if (f) r.fonte = f.slice(0, 500);
  return r;
}

// Un piatto con le sue sotto-ricette: { "ricette": [piatto, base, base...] }. Gli id già usati
// nella raccolta cambiano, insieme ai rimandi; i rimandi a ricette che non ci sono si tolgono.
function normalizzaTutto(x, fonte) {
  const l = Array.isArray(x?.ricette) ? x.ricette : [x], r = normalizza(l[0], fonte);
  if (!r) return null;
  let extra = l.slice(1, 9).map(y => normalizza(y, fonte)).filter(y => y && y.passaggi.length && y.id !== r.id);
  extra = extra.filter((y, i) => extra.findIndex(z => z.id === y.id) === i);
  for (const y of extra) { delete y.sottoricette; y.tag = ['base']; const suoi = new Set(y.passaggi.map(p => p.id)); y.passaggi.forEach(p => { p.dopo = p.dopo.filter(d => suoi.has(d)); }); }
  const togli = id => { r.sottoricette = r.sottoricette.filter(z => z.id !== id); r.passaggi.forEach(p => { p.dopo = p.dopo.filter(d => d !== id); }); };
  for (const y of [...(r.sottoricette || [])]) if (!extra.some(z => z.id === y.id)) togli(y.id);
  extra = extra.filter(y => (r.sottoricette || []).some(z => z.id === y.id));
  if (!r.sottoricette?.length) delete r.sottoricette;
  const presi = new Set([...grezze().map(y => y.id), ...r.passaggi.map(p => p.id)]);
  for (const y of extra) {
    let id = y.id, n = 2; while (presi.has(id)) id = y.id + '-' + n++;
    presi.add(id); if (id === y.id) continue;
    r.sottoricette.forEach(z => { if (z.id === y.id) z.id = id; }); r.passaggi.forEach(p => { p.dopo = p.dopo.map(d => d === y.id ? id : d); }); y.id = id;
  }
  return { r, extra };
}

// ---- schema.org ----
const DIETE_SO = { vegano: 'https://schema.org/VeganDiet', vegetariano: 'https://schema.org/VegetarianDiet' };
const isoDurata = sec => { const m = Math.round(sec / 60), h = Math.floor(m / 60); return 'PT' + (h ? h + 'H' : '') + (m % 60 || !h ? (m % 60) + 'M' : ''); };
const plain = s => String(s).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const passoSO = p => ({ '@type': 'HowToStep', name: p.titolo, text: p.testo || p.titolo });
function aSchemaOrg(r) {
  const o = {
    '@context': 'https://schema.org', '@type': 'Recipe', name: r.titolo, ...(r.descrizione ? { description: r.descrizione } : {}),
    recipeYield: `${r.porzioni} porzioni`, recipeCategory: CORSI_TUTTI.find(c => c[0] === corsoDi(r))?.[1].replace(/ \(.*\)/, ''),
    totalTime: isoDurata(durataRicetta(r)),
    recipeIngredient: r.ingredienti.map(i => (i.q > 0 ? plain(qta(i.q, i.u)) + ' ' : '') + i.nome + (i.opzionale ? ' (facoltativo)' : '')),
    recipeInstructions: r.prep ? [...r.prep.map(q => ({ '@type': 'HowToSection', name: q.r.titolo, itemListElement: r.passaggi.filter(p => p.sotto === q.id).map(passoSO) })), { '@type': 'HowToSection', name: r.titolo, itemListElement: r.passaggi.filter(p => !p.sotto).map(passoSO) }] : r.passaggi.map(passoSO),
    ...(serveA(r).length ? { tool: serveA(r).map(a => ({ '@type': 'HowToTool', name: NOME_ATT[a] })) } : {}),
    ...(kcalDi(r) ? { nutrition: { '@type': 'NutritionInformation', calories: kcalDi(r) + ' kcal' } } : {}),
    ...(urlSicuro(r.fonte?.url || r.fonte) ? { isBasedOn: r.fonte.url || r.fonte } : {})
  };
  const diete = [...DIETE.filter(d => dieteDi(r).has(d)).map(d => DIETE_SO[d]).filter(Boolean), ...(senza(r, 'glutine') ? ['https://schema.org/GlutenFreeDiet'] : [])];
  if (diete.length) o.suitableForDiet = diete;
  // la versione completa viaggia già unita, così non serve avere le sotto-ricette
  const { modificata, note, sottoricette, prep, proprie, ...pulita } = r, senzaRif = ({ sotto, nomeSotto, ...x }) => x;
  o.ricettaGuidata = { ...pulita, ingredienti: r.ingredienti.map(senzaRif), passaggi: r.passaggi.map(senzaRif) };
  return o;
}
function trovaRecipe(o, prof = 0) {
  if (!o || typeof o !== 'object' || prof > 6) return null;
  if (Array.isArray(o)) { for (const x of o) { const t = trovaRecipe(x, prof + 1); if (t) return t; } return null; }
  const t = o['@type']; if (t === 'Recipe' || (Array.isArray(t) && t.includes('Recipe'))) return o;
  return trovaRecipe(o['@graph'], prof + 1) || (o.mainEntity ? trovaRecipe(o.mainEntity, prof + 1) : null);
}
const FRAZ = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
function leggiNumero(t) {
  t = String(t).trim().replace(',', '.');
  const f = t.match(/^(\d+)?\s*([½¼¾⅓⅔])$/); if (f) return (+(f[1] || 0)) + FRAZ[f[2]];
  const d = t.match(/^(\d+)\s*\/\s*(\d+)$/); if (d) return +d[1] / +d[2];
  const r = t.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)$/); if (r) return (+r[1] + +r[2]) / 2;
  return parseFloat(t);
}
const UNITA = [[/^(kg|chili|chilogramm[io])$/i, 1000, 'g'], [/^(g|gr|grammi|grammo)$/i, 1, 'g'], [/^(mg)$/i, 0.001, 'g'], [/^(l|lt|litr[io])$/i, 1000, 'ml'], [/^(dl)$/i, 100, 'ml'], [/^(cl)$/i, 10, 'ml'], [/^(ml)$/i, 1, 'ml'],
  [/^(cucchiai|cucchiaio|tbsp)$/i, 15, 'ml'], [/^(cucchiain[io]|tsp)$/i, 5, 'ml'], [/^(tazz[ae]|cups?)$/i, 240, 'ml'], [/^(pz|pezz[io]|spicch[io]+|fett[ae]|fogli[ae]|ramett[io]|mazzett[io]|pizzic[oh]i?)$/i, 1, 'pz']];
function leggiIngrediente(s, k) {
  const t = testo(String(s).replace(/<[^>]*>/g, ''), 120), N = '(\\d+(?:[.,]\\d+)?(?:\\s*[-/]\\s*\\d+(?:[.,]\\d+)?)?|\\d*\\s*[½¼¾⅓⅔])';
  let m = t.match(new RegExp('^' + N + '\\s*([a-zA-Zà-ù]+)?\\.?\\s+(?:di\\s+|d\\x27)?(.+)$'));
  let q = 0, u = 'pz', nome = t;
  if (m) {
    const un = m[2] && UNITA.find(([re]) => re.test(m[2]));
    q = leggiNumero(m[1]); nome = un ? m[3] : ((m[2] ? m[2] + ' ' : '') + m[3]);
    if (un) { q *= un[1]; u = un[2]; }
  } else if ((m = t.match(new RegExp('^(.+?)\\s+' + N + '\\s*(kg|g|gr|ml|l|cl|dl)\\b', 'i')))) {
    const un = UNITA.find(([re]) => re.test(m[3])); nome = m[1]; q = leggiNumero(m[2]) * un[1]; u = un[2];
  } else if ((m = t.match(new RegExp('^(.+?)\\s+' + N + '$')))) { nome = m[1]; q = leggiNumero(m[2]); }
  if (/q\.?\s?b\.?|quanto basta/i.test(t)) { q = 0; nome = nome.replace(/,?\s*q\.?\s?b\.?|quanto basta/ig, '').trim(); }
  return { id: 'i' + (k + 1), nome: nome.replace(/^[,\s]+/, '').slice(0, 80) || t, q: Number.isFinite(q) ? Math.round(q * 10) / 10 : 0, u, reparto: 'Altro' };
}
function istruzioni(x) {
  if (!x) return [];
  if (typeof x === 'string') return x.replace(/<[^>]*>/g, ' ').split(/\n+|(?<=\.)\s+(?=[A-ZÀ-Ù])/).map(t => testo(t, 800)).filter(t => t.length > 3);
  if (Array.isArray(x)) return x.flatMap(istruzioni);
  if (x.itemListElement) return istruzioni(x.itemListElement);
  return [testo(String(x.text || x.name || '').replace(/<[^>]*>/g, ' '), 800)].filter(Boolean);
}
// Stima tipo e durata di un passaggio scritto in prosa.
function stimaPassaggio(t, k, prec) {
  const m = t.match(/(\d+(?:[.,]\d+)?)(?:\s*[-–]\s*(\d+))?\s*(ore|ora|h\b|minuti|minuto|min\b|')/i);
  let dur = m ? (m[2] ? (+m[1].replace(',', '.') + +m[2]) / 2 : +m[1].replace(',', '.')) * (/^(ore|ora|h)$/i.test(m[3]) ? 3600 : 60) : 0;
  const passivo = /(forno|inforn|cuoc|bollire|bollore|lessa|sobbol|riposa|lievit|marin|raffredd|rassod|frigo|ammoll|stufa)/i.test(t) && (dur >= 600 || !dur);
  if (!dur) dur = passivo ? 1200 : 300;
  const p = { id: 'p' + (k + 1), titolo: (x => x.length <= 70 ? x : x.slice(0, 70).replace(/\s+\S*$/, '') + '…')(t.split(/[.;:]/)[0]), testo: t, tipo: passivo ? 'passivo' : 'attivo', durata: Math.round(Math.min(dur, 86400)), dopo: prec ? [prec] : [] };
  if (passivo && /forno|inforn/i.test(t)) { p.risorsa = 'forno'; const g = t.match(/(\d{3})\s*°/); if (g) p.temperatura = +g[1]; }
  else if (passivo && /(cuoc|bollire|bollore|lessa|sobbol|pentola|padella|tegame)/i.test(t)) p.risorsa = 'fornello';
  return p;
}
function daSchemaOrg(o, url) {
  if (o.ricettaGuidata && typeof o.ricettaGuidata === 'object') return normalizza(o.ricettaGuidata, url);
  const pas = []; istruzioni(o.recipeInstructions).slice(0, 60).forEach((t, k) => pas.push(stimaPassaggio(t, k, pas[k - 1]?.id)));
  const cat = String(Array.isArray(o.recipeCategory) ? o.recipeCategory[0] : o.recipeCategory || '').toLowerCase();
  const corso = cat.includes('antipast') ? 'antipasto' : cat.includes('prim') ? 'primo' : cat.includes('second') ? 'secondo' : cat.includes('contorn') ? 'contorno' : /dolc|dessert/.test(cat) ? 'dolce' : null;
  const diete = (Array.isArray(o.suitableForDiet) ? o.suitableForDiet : [o.suitableForDiet]).map(String);
  const yieldN = parseInt(String(Array.isArray(o.recipeYield) ? o.recipeYield[0] : o.recipeYield || '').match(/\d+/)?.[0]);
  return normalizza({
    titolo: testo(plain(o.name || ''), 80), descrizione: testo(plain(String(o.description || '').replace(/<[^>]*>/g, '')), 300), porzioni: yieldN || 4,
    tag: corso ? [corso] : [], diete: [diete.some(d => /Vegan/.test(d)) && 'vegano', diete.some(d => /Vegetarian/.test(d)) && 'vegetariano'].filter(Boolean),
    kcal: parseInt(String(o.nutrition?.calories || '').match(/\d+/)?.[0]) || undefined,
    ingredienti: (Array.isArray(o.recipeIngredient) ? o.recipeIngredient : Array.isArray(o.ingredients) ? o.ingredients : []).slice(0, 80).map(x => plain(x)).map(leggiIngrediente),
    passaggi: pas
  }, url || (typeof o.url === 'string' ? o.url : null));
}

// ---- proposta da confermare ----
function apriProposta(r, da, stima, extra = []) {
  dettaglio = { proposta: r, extra, da, stima: !!stima, pers: r.porzioni, ultimoFuoco: document.activeElement };
  disegnaDettaglio(true);
}
function confermaProposta() {
  const r = dettaglio?.proposta, extra = dettaglio?.extra || [], trova = x => extra.find(y => y.id === x) || grezza(x);
  if (!r || valida(r, trova).length || extra.some(y => valida(y, trova).length)) return;
  let id = r.id, n = 2; const usato = x => grezze().some(y => y.id === x) || extra.some(y => y.id === x);
  while (usato(id)) id = r.id + '-' + n++;
  r.id = id; S.importate = [...(S.importate || []), ...extra, r]; salva();
  dettaglio = { id: r.id, ultimoFuoco: null, modifica: false }; disegnaDettaglio(true);
}

// ---- prompt per Claude ----
const ISTRUZIONI_FORMATO = `Trasforma la ricetta in JSON nel formato ricetta-guidata/0.3. Rispondi solo con l'oggetto JSON, senza testo prima o dopo.
Campi della ricetta: "standard":"ricetta-guidata/0.3", "id" (minuscole e trattini), "titolo", "descrizione" (una frase), "porzioni" (numero), "tag" (un elenco con una sola portata tra antipasto, primo, secondo, contorno, dolce), "diete" (solo se certo: vegano, vegetariano, pescetariano), "allergeni" (tra: ${ALL_ID.join(', ')}; elenco vuoto se nessuno), "kcal" (stima per porzione, numero intero, contando solo ciò che si mangia), "ingredienti", "passaggi".
Ogni ingrediente: {"id":"i1","nome":"...","q":numero,"u":"g"|"ml"|"pz","reparto":uno tra ${REPARTI.join(', ')}}; aggiungi "opzionale":true se facoltativo. Converti in g, ml o pz (cucchiaio = 15 ml, cucchiaino = 5 ml); per q.b. metti q 0.
Ogni passaggio: {"id":"p1","titolo":"verbo all'imperativo, breve","testo":"istruzione completa","tipo":"attivo" se tiene occupate le mani oppure "passivo" se va da solo (forno, bollitura, riposo),"durata":secondi,"dopo":[id dei passaggi che devono finire prima],"ingredienti":[id usati]}. Per un passivo aggiungi "avvio" (secondi di lavoro per avviarlo) e, se occupa un attrezzo, "risorsa" tra ${Object.keys(NOME_ATT).join(', ')} con "temperatura" in °C per il forno. Se un passaggio si può fare prima aggiungi "anticipabile":{"ore":numero,"come":"come conservarlo"}. Se tutta la ricetta si può preparare prima e riscaldare, aggiungi alla ricetta "riscaldabile":{"risorsa":"forno"|"fornello"|"microonde","durata":secondi,"temperatura":°C se forno}.
Se il piatto contiene preparazioni che starebbero in piedi da sole (besciamella, ragù, brodo, crema), scrivile come ricette a parte e rispondi con {"ricette":[il piatto, le altre]}. Nel piatto metti "sottoricette":[{"id":"besciamella","dose":1}], dove "dose" è quante volte serve la ricetta così come l'hai scritta, e nel passaggio che la usa metti il suo id in "dopo". Gli ingredienti e i passaggi della preparazione stanno solo nella sua ricetta, non nel piatto. Se si può fare tutta prima, aggiungile "anticipabile":{"ore":numero,"come":"..."}. Non separare le operazioni semplici come un soffritto o un trito.
Le dipendenze devono essere quelle vere: due preparazioni indipendenti non dipendono l'una dall'altra. Se un dato manca, stimalo con prudenza. Non inventare ingredienti che non ci sono.`;
const PROMPT_CHAT = `${ISTRUZIONI_FORMATO}\nLa ricetta è nella foto (o nel testo) che ti allego. Alla fine incollerò il JSON nell'app Cucina guidata, in Ricette, Importa, Testo o JSON.`;
async function chiediClaude(input, opz, msgEl) {
  const el = $(msgEl); if (el) el.innerHTML = '<p class="meta">Claude sta leggendo la ricetta… può volerci un minuto.</p>';
  try {
    return await claudeSample.json(input, { modelTier: 'default', ...opz });
  } catch (e) {
    const m = $(msgEl); if (m) m.innerHTML = `<p class="warn">${e?.code === 'not_granted' ? 'Serve il permesso di usare Claude da questa pagina.' : e?.code === 'rate_limited' ? 'Troppe richieste: riprova tra qualche minuto.' : 'Claude non è riuscito a leggere la ricetta. Riprova.'}</p>`;
    return null;
  }
}
function riduciFoto(file) {
  return new Promise(ok => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, 1600 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(b => ok(b || file), 'image/jpeg', 0.85); };
    img.onerror = () => { URL.revokeObjectURL(url); ok(file); };
    img.src = url;
  });
}
async function importaDaFoto() {
  const files = [...($('#fotoIn')?.files || [])].filter(f => /^image\//.test(f.type)).slice(0, 4);
  if (!files.length) { $('#fotoMsg').innerHTML = '<p class="warn">Scegli una o più foto della ricetta.</p>'; return; }
  if (!claudeSample) return;
  const b = $('#fotoBtn'); b.disabled = true;
  const imgs = await Promise.all(files.map(riduciFoto));
  const x = await chiediClaude(`${ISTRUZIONI_FORMATO}\nLa ricetta è nelle ${imgs.length > 1 ? imgs.length + ' foto allegate, in ordine' : 'foto allegata'}.`, { images: imgs }, '#fotoMsg');
  if (b.isConnected) b.disabled = false;
  const { r, extra } = normalizzaTutto(x) || {};
  if (!r || !r.passaggi.length) { if (x) $('#fotoMsg').innerHTML = '<p class="warn">Nella foto non ho trovato una ricetta leggibile.</p>'; return; }
  $('#fotoMsg').innerHTML = ''; apriProposta(r, 'dalla foto', false, extra);
}
// Dal sito: prima prova a leggere la pagina e i dati schema.org; se il sito non lo permette,
// propone di incollare il testo della pagina (lo legge Claude) o il pulsante dei preferiti.
async function importaDaSito() {
  const url = ($('#webUrl')?.value || '').trim(), msg = $('#webMsg');
  if (!urlSicuro(url)) { msg.innerHTML = '<p class="warn">Incolla l\'indirizzo completo della pagina, che inizia con https://</p>'; return; }
  S.webUrl = url; salva();
  msg.innerHTML = '<p class="meta">Leggo la pagina…</p>';
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    const res = await fetch(url, { signal: ctl.signal, credentials: 'omit', referrerPolicy: 'no-referrer' }); clearTimeout(t);
    const html = (await res.text()).slice(0, 3000000);
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const sc of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let j; try { j = JSON.parse(sc.textContent); } catch (e) { continue; }
      const so = trovaRecipe(j); const r = so && daSchemaOrg(so, url);
      if (r && r.passaggi.length) { msg.innerHTML = ''; apriProposta(r, 'dal sito', true); return; }
    }
    msg.innerHTML = '<p class="warn">Nella pagina non trovo i dati della ricetta in formato standard.</p>';
  } catch (e) {
    msg.innerHTML = '<p class="warn">Il sito non permette di leggere la pagina da qui.</p>';
  }
  $('#webPiano').hidden = false;
}
async function importaTestoConClaude() {
  const t = ($('#webTxt')?.value || '').trim(), url = ($('#webUrl')?.value || '').trim();
  if (t.length < 40) { $('#webMsg').innerHTML = '<p class="warn">Incolla il testo della ricetta, con ingredienti e procedimento.</p>'; return; }
  if (!claudeSample) return;
  const x = await chiediClaude(`${ISTRUZIONI_FORMATO}\nEcco il testo copiato dalla pagina${urlSicuro(url) ? ' ' + url : ''}, tra le righe di trattini:\n-----\n${t.slice(0, 30000)}\n-----`, {}, '#webMsg');
  const { r, extra } = normalizzaTutto(x, urlSicuro(url) ? url : null) || {};
  if (!r || !r.passaggi.length) { if (x) $('#webMsg').innerHTML = '<p class="warn">Nel testo non ho trovato una ricetta.</p>'; return; }
  $('#webMsg').innerHTML = ''; apriProposta(r, 'dal sito', false, extra);
}
// Pulsante da mettere tra i preferiti: sulla pagina di una ricetta prende i dati schema.org
// e li porta sul sito di Cucina guidata, dove la ricetta si conferma.
const BOOKMARKLET = `javascript:(()=>{const s=[...document.querySelectorAll('script[type="application/ld+json"]')].map(x=>x.textContent).filter(t=>/Recipe/.test(t)).slice(0,3);if(!s.length){alert('In questa pagina non trovo una ricetta in formato standard.');return}location.href='${SITO}#importa='+encodeURIComponent(JSON.stringify({u:location.href,s}))})()`;
function importaDaIndirizzo() {
  if (!location.hash.startsWith('#importa=')) return false;
  let d = null; try { d = JSON.parse(decodeURIComponent(location.hash.slice(9, 600000))); } catch (e) { d = null; }
  history.replaceState(null, '', location.pathname + location.search + '#ricette');
  const u = urlSicuro(d?.u) ? d.u : null;
  mostra();
  for (const t of Array.isArray(d?.s) ? d.s.slice(0, 3) : []) {
    let j; try { j = JSON.parse(String(t).slice(0, 500000)); } catch (e) { continue; }
    const so = trovaRecipe(j), r = so && daSchemaOrg(so, u);
    if (r && r.passaggi.length) { apriProposta(r, 'dal sito', true); return true; }
  }
  return true;
}
addEventListener('hashchange', importaDaIndirizzo);
// App installabile e usabile senza rete, solo sul sito pubblico (non dentro Claude né nell'APK)
if ('serviceWorker' in navigator && /\.github\.io$/.test(location.hostname)) navigator.serviceWorker.register('sw.js').catch(() => { });

function importaHtml() {
  const tab = ['foto', 'sito', 'json'].includes(S.impTab) ? S.impTab : 'foto';
  const T = [['foto', 'Da foto'], ['sito', 'Da sito web'], ['json', 'Testo o JSON']];
  const suClaude = !!claudeSample;
  let corpo = '';
  if (tab === 'foto') corpo = suClaude
    ? `<p>Fotografa la ricetta (un libro, un foglio, uno schermo) o scegli le foto dalla galleria, fino a 4 in ordine. Claude la trascrive nel formato standard e te la propone: la aggiungi solo se confermi.</p>
      <input type="file" id="fotoIn" accept="image/*" multiple>
      <button class="pri" id="fotoBtn">Leggi la ricetta</button><div id="fotoMsg" role="status"></div>`
    : `<p>La lettura delle foto usa Claude e funziona nell'app aperta dentro Claude. Da qui puoi copiare le istruzioni, incollarle in una chat con Claude insieme alla foto, e poi incollare il risultato in «Testo o JSON».</p>
      <button class="pri" id="copiaPrompt">Copia le istruzioni per Claude</button> <span id="cpMsg" role="status"></span><textarea id="cpTxt" class="hid" readonly></textarea>`;
  else if (tab === 'sito') corpo = `<p>Incolla l'indirizzo della pagina con la ricetta: te la propongo da confermare, e nella ricetta resta il link alla fonte.</p>
      <div class="webrow"><input id="webUrl" type="url" inputmode="url" placeholder="https://…" value="${esc(S.webUrl || '')}" autocomplete="off"><button class="pri" id="webBtn">Importa</button></div>
      <div id="webMsg" role="status"></div>
      <div id="webPiano" hidden>
        ${suClaude ? `<p><b>Piano B.</b> Sulla pagina seleziona tutto il testo e copialo, poi incollalo qui: lo legge Claude.</p>
        <textarea id="webTxt" rows="6" placeholder="Testo della pagina, con ingredienti e procedimento"></textarea><button class="pri" id="webTxtBtn">Leggi il testo con Claude</button>` : ''}
        <p><b>${suClaude ? 'Piano C' : 'Piano B'}.</b> Sul computer trascina questo pulsante nella barra dei preferiti: <a class="btnlink bm" href="${esc(BOOKMARKLET)}">→ Cucina guidata</a>. Poi, sulla pagina della ricetta, premilo: la ricetta arriva sul sito di Cucina guidata da confermare. <button class="link" id="copiaBm">Copia il codice del pulsante</button> <span id="bmMsg" role="status"></span><textarea id="bmTxt" class="hid" readonly></textarea></p>
      </div>`;
  else corpo = `<p>Incolla il JSON di una ricetta nel formato <a href="#standard">ricetta-guidata</a> (anche un elenco, o un oggetto <code>{"ricette": [...], "tecniche": [...]}</code>) oppure una ricetta <a href="https://schema.org/Recipe" target="_blank" rel="noopener noreferrer">schema.org</a> in JSON-LD.</p>
      <textarea id="impTxt" rows="8" spellcheck="false" placeholder='{"standard": "ricetta-guidata/0.3", "id": "...", ...}'></textarea>
      <button class="pri" id="impBtn">Importa</button><div id="impMsg" role="status"></div>`;
  return `<details class="imp" id="imp" ${aperti.imp ? 'open' : ''}><summary>Importa una ricetta</summary>
    <div class="seg imps" role="tablist">${T.map(([k, n]) => `<button data-imptab="${k}" role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    ${corpo}<p class="meta">Le ricette importate restano salvate solo su questo dispositivo.</p></details>`;
}

// Testo per WhatsApp: titolo, persone, ingredienti ricalcolati, passaggi e fonte.
function testoCondivisione(r, pers, perChi) {
  const righe = [`*${r.titolo}*`, `${perChi ? 'Dosi per ' + perChi : `Per ${pers} ${pers === 1 ? 'persona' : 'persone'}`} · ${durata(durataRicetta(r))}`, '', '*Ingredienti*'];
  const rigaI = i => righe.push(`- ${i.q > 0 ? plain(qta(i.q * pers / r.porzioni, i.u)) + ' ' : ''}${i.nome}${i.q > 0 ? '' : ' (q.b.)'}${i.opzionale ? ' (facoltativo)' : ''}`);
  const mie = r.proprie || r;
  mie.ingredienti.forEach(rigaI);
  for (const q of r.prep || []) { righe.push(`_${q.r.titolo}_`); r.ingredienti.filter(i => i.sotto === q.id).forEach(rigaI); }
  // il testo di un passaggio che va da solo comincia da come si avvia
  const passi = l => l.forEach((p, k) => righe.push(`${k + 1}. ${p.testo || p.titolo}`));
  for (const q of r.prep || []) { righe.push('', `*${q.r.titolo}*`); passi(r.passaggi.filter(p => p.sotto === q.id)); }
  righe.push('', r.prep ? `*${r.titolo}*` : '*Procedimento*'); passi(mie.passaggi);
  const f = r.fonte?.url || r.fonte; if (urlSicuro(f)) righe.push('', `Fonte: ${f}`);
  righe.push('', `Cucina guidata: ${SITO}`);
  return righe.join('\n').slice(0, 6000);
}

H?.ready ? H.ready(start) : start(H?.data ?? null);
}
