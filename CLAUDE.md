# Instruções para este repositório

- Antes de criar ou alterar um visual, leia e siga o **[DESIGN.md](DESIGN.md)**: cores padrão (primária azul-claro `#6CBEEB`, texto `#0F2B45`, painel `#F1F8FD`), formas, opções de formatação e comportamento esperados.
- Cada visual fica em `visuals/<nome>/` com `README.md`, `docs/` (imagens) e `dist/` (`.pbiviz` gerado por `npx pbiviz package`).
- Ao mudar um visual: aumente a versão em `pbiviz.json` e `package.json`, rode `npm run lint`, `npx tsc --noEmit -p .` e `npx pbiviz package`, e faça commit do novo `dist/*.pbiviz` (removendo o antigo).
- Visual novo: siga o checklist no fim do `DESIGN.md`.
- Identificador (`guid` no `pbiviz.json`) sempre curto: camelCase de até 12 caracteres, só letras e números, começando por letra, igual ao `name` e sem o código hexadecimal que o `pbiviz new` acrescenta (ex.: `histComp`, não `historicoComparativo557F…`). O Power BI monta caminhos com o identificador repetido, e um identificador longo estoura o limite de 260 caracteres do Windows. Confira que nenhum outro visual do repositório usa o mesmo. Não mude o identificador de um visual existente sem o usuário pedir: o Power BI passa a tratá-lo como outro visual.
