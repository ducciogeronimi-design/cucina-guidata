# Cucina guidata (POC)

App web di cucina guidata: scegli le ricette, l'app crea un piano con i passaggi di più piatti in parallelo, la lista della spesa e una guida passo passo con timer e indicazioni sulla tecnica.

## File

- `index.html`: pagina e stili
- `app.js`: interfaccia (sezioni Ricette, Menu, Cucina, Attrezzi, Standard)
- `plan.js`: pianificatore (un cuoco, attrezzi con capacità, allineamento della fine, nessuna dipendenza dal DOM)
- `tecniche.json`: libreria delle tecniche
- `ricette/*.json`: ricette nel formato `ricetta-guidata/0.3`; un piatto può richiamarne altre con `sottoricette`

## Provarla in locale

```
python3 -m http.server 8765
```

poi apri http://localhost:8765

## Dati

Nessun server e nessun account: ricette importate, attrezzatura e stato della cottura restano nel `localStorage` del browser.
