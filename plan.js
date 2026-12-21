// Pianificatore: un solo cuoco, risorse con capacità (forno, fornelli).
// Tempi in secondi. Nessuna dipendenza dal DOM, così si può testare in Node.
(function (root) {
  const CAP = { forno: 1, fornello: 4 };
  // CAP si può cambiare dall'esterno (attrezzatura di casa). Un attrezzo a zero viene
  // pianificato come se ce ne fosse uno: chi chiama mostra l'avviso che manca.
  const cap = r => Math.max(1, CAP[r] ?? 99);
  // persone che cucinano: 1 di base, 2 per simulare un aiuto
  const mani = () => Math.max(1, CAP.mani || 1);
  const ov = (a, b, c, d) => a < d && c < b;

  // Converte le ricette scelte in un elenco piatto di passaggi.
  // sel: [{ r: ricetta, porzioni }], esclusi: insieme di chiavi "ricetta:passaggio" fatte prima.
  function passi(sel, esclusi) {
    const out = [];
    for (const { r } of sel) for (const p of r.passaggi) {
      const k = r.id + ':' + p.id;
      if (esclusi && esclusi.has(k)) continue;
      const passivo = p.tipo === 'passivo';
      out.push({
        k, r, p, tipo: p.tipo, dur: p.durata,
        // un avvio sotto il minuto (accendere il forno, togliere un coperchio) si incastra
        // tra un gesto e l'altro e non blocca il cuoco
        avvio: passivo ? ((p.avvio || 30) >= 60 ? p.avvio : 0) : p.durata,
        res: p.risorsa || null,
        dopo: (p.dopo || []).map(d => r.id + ':' + d)
      });
    }
    return out;
  }

  function liberoCuoco(iv, t, len) {
    let s = t, mosso = true;
    while (mosso) { mosso = false; for (const [a, b] of iv) if (ov(s, s + len, a, b)) { s = b; mosso = true; } }
    return s;
  }

  function maxSovrap(iv, s, e) {
    const ev = [];
    for (const [a, b] of iv) if (ov(s, e, a, b)) ev.push([Math.max(a, s), 1], [Math.min(b, e), -1]);
    ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    let c = 0, m = 0;
    for (const [, d] of ev) { c += d; if (c > m) m = c; }
    return m;
  }

  function liberaRisorsa(iv, c, t, len) {
    const cand = [t, ...iv.map(v => v[1]).filter(e => e > t)].sort((a, b) => a - b);
    for (const s of cand) if (maxSovrap(iv, s, s + len) < c) return s;
    return cand[cand.length - 1];
  }

  function adatta(x, t, cuoco, ris) {
    let s = t;
    for (let i = 0; i < 500; i++) {
      const a = mani() > 1 ? liberaRisorsa(cuoco, mani(), s, x.avvio) : liberoCuoco(cuoco, s, x.avvio);
      const b = x.res ? liberaRisorsa(ris[x.res] || [], cap(x.res), a, x.dur) : a;
      if (b === a) return a;
      s = b;
    }
    return s;
  }

  // o: { t0, fissi: {k: {s, e, cuoco:[s,e]|null, res}}, minimo: {k: t} }
  function pianifica(lista, o = {}) {
    const t0 = o.t0 || 0, fissi = o.fissi || {}, minimo = o.minimo || {};
    const cuoco = [], ris = {}, fine = {};
    const aggiungi = (r, s, e) => { if (r) (ris[r] ??= []).push([s, e]); };
    for (const [k, f] of Object.entries(fissi)) { fine[k] = f.e; if (f.cuoco) cuoco.push(f.cuoco); aggiungi(f.res, f.s, f.e); }
    const perK = Object.fromEntries(lista.map(x => [x.k, x]));
    const succ = {};
    lista.forEach(x => x.dopo.forEach(d => (succ[d] ??= []).push(x.k)));
    const prio = {};
    const P = k => prio[k] ??= perK[k].dur + Math.max(0, ...(succ[k] || []).filter(s => perK[s]).map(P));
    lista.forEach(x => P(x.k));
    if (o.rumore) for (const k in prio) prio[k] *= o.rumore[k] ?? 1;

    const out = {};
    let resto = lista.slice();
    while (resto.length) {
      let best = null;
      for (const x of resto) {
        let t = t0, pronto = true;
        for (const d of x.dopo) {
          const e = out[d] ? out[d].e : (d in fine ? fine[d] : (perK[d] ? null : -Infinity));
          if (e === null) { pronto = false; break; }
          t = Math.max(t, e);
        }
        if (!pronto) continue;
        if (minimo[x.k] != null) t = Math.max(t, minimo[x.k]);
        const s = adatta(x, t, cuoco, ris);
        if (!best || s < best.s || (s === best.s && prio[x.k] > prio[best.x.k])) best = { x, s };
      }
      if (!best) break; // dipendenze circolari: si ferma
      const { x, s } = best;
      out[x.k] = { s, e: s + x.dur, cs: s, ce: s + x.avvio };
      cuoco.push([s, s + x.avvio]);
      aggiungi(x.res, s, s + x.dur);
      resto = resto.filter(y => y !== x);
    }
    return out;
  }

  // Sposta in avanti le ricette che finiscono prima, così tutto è pronto insieme.
  function allinea(lista, out) {
    const perR = {};
    lista.forEach(x => (perR[x.r.id] ??= []).push(x));
    const fineR = id => Math.max(...perR[id].map(x => out[x.k].e));
    const ids = Object.keys(perR);
    if (ids.length < 2) return out;
    const M = Math.max(...ids.map(fineR));
    for (const id of ids) {
      const gap = M - fineR(id);
      if (gap < 60) continue;
      const passiR = perR[id].slice().sort((a, b) => out[a.k].s - out[b.k].s);
      let best = null;
      for (let i = 0; i < passiR.length; i++) {
        const mobili = passiR.slice(i), mk = new Set(mobili.map(x => x.k));
        const cuoco = [], ris = {};
        for (const x of lista) if (!mk.has(x.k)) {
          const q = out[x.k];
          cuoco.push([q.cs, q.ce]);
          if (x.res) (ris[x.res] ??= []).push([q.s, q.e]);
        }
        for (let d = gap; d >= 30; d -= 30) {
          const r2 = Object.fromEntries(Object.entries(ris).map(([k, v]) => [k, v.slice()]));
          const c2 = cuoco.slice();
          let ok = true;
          for (const x of mobili) {
            const q = out[x.k];
            if (q.ce > q.cs) {
              if (maxSovrap(c2, q.cs + d, q.ce + d) >= mani()) { ok = false; break; }
              c2.push([q.cs + d, q.ce + d]);
            }
            if (x.res) {
              const iv = r2[x.res] ??= [];
              if (maxSovrap(iv, q.s + d, q.e + d) >= cap(x.res)) { ok = false; break; }
              iv.push([q.s + d, q.e + d]);
            }
          }
          if (ok) { if (!best || d > best.d) best = { d, mk }; break; }
        }
        if (best && best.d === gap) break;
      }
      if (best) for (const k of best.mk) { const q = out[k]; q.s += best.d; q.e += best.d; q.cs += best.d; q.ce += best.d; }
    }
    return out;
  }

  // Avvia i passaggi passivi il più tardi possibile senza ritardare chi li segue
  // (es. il forno non resta acceso a vuoto).
  function giustoInTempo(lista, out) {
    const succ = {};
    lista.forEach(x => x.dopo.forEach(d => (succ[d] ??= []).push(x.k)));
    const passivi = lista.filter(x => x.tipo === 'passivo' && succ[x.k]).sort((a, b) => out[b.k].s - out[a.k].s);
    for (const x of passivi) {
      const q = out[x.k];
      const slack = Math.min(...succ[x.k].filter(k => out[k]).map(k => out[k].s)) - q.e;
      if (!(slack >= 30)) continue;
      const cuoco = [], ris = [];
      for (const y of lista) if (y !== x && out[y.k]) {
        cuoco.push([out[y.k].cs, out[y.k].ce]);
        if (y.res && y.res === x.res) ris.push([out[y.k].s, out[y.k].e]);
      }
      for (let d = Math.floor(slack / 30) * 30; d >= 30; d -= 30) {
        if (q.ce > q.cs && maxSovrap(cuoco, q.cs + d, q.ce + d) >= mani()) continue;
        if (x.res && maxSovrap(ris, q.s + d, q.e + d) >= cap(x.res)) continue;
        q.s += d; q.e += d; q.cs += d; q.ce += d;
        break;
      }
    }
    return out;
  }

  // Prova più ordini di priorità e tiene quello che finisce prima.
  function migliore(lista, o = {}) {
    let seme = 7;
    const rnd = () => (seme = (seme * 16807) % 2147483647) / 2147483647;
    const durata = out => Math.max(0, ...Object.values(out).map(q => q.e));
    let best = pianifica(lista, o), bd = durata(best);
    for (let i = 0; i < 40; i++) {
      const rumore = Object.fromEntries(lista.map(x => [x.k, 0.6 + rnd() * 0.8]));
      const out = pianifica(lista, { ...o, rumore });
      const d = durata(out);
      if (d < bd - 1) { best = out; bd = d; }
    }
    return best;
  }

  const api = { CAP, passi, pianifica, migliore, allinea, giustoInTempo };
  if (typeof module !== 'undefined') module.exports = api; else root.Plan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
