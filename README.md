# Power BI Custom Visuals

**⬇️ Baixe os visuais em: https://artur-marcolino.github.io/powerbi-custom-visual/**

Coleção de **visuais personalizados para Power BI**, feitos em TypeScript + HTML/CSS com o SDK oficial (`powerbi-visuals-tools`). Cada visual tem sua pasta em [`visuals/`](visuals/) com código, documentação e o arquivo **`.pbiviz` pronto para importar**.

## Visuais

| Visual | O que faz | Download |
|---|---|---|
| [**Filtro em Pop-up**](visuals/filtro-popup/) | Botão "Abrir Filtros" que abre um pop-up com slicers: filtros simples, filtros aninhados em árvore (ex.: Ano › Mês), filtros em cascata (como as segmentações nativas), colunas de várias tabelas, pesquisa, forçar seleção, fechar ao clicar fora ou ao tirar o mouse, limpar todos, copiar/colar, sincronização entre páginas, modo catálogo (muitos filtros, leve e completo) e formatação completa. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/filtro-popup.pbiviz) |
| [**Segmentação Estilizada**](visuals/segmentacao/) | Substituto da segmentação nativa com três estilos: blocos (botões), lista vertical ou suspenso, com forçar seleção (sempre um item marcado), parâmetros de campo como na nativa e suspenso que fecha ao tirar o mouse. Mesmo padrão visual e de formatação do Filtro em Pop-up. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/segmentacao.pbiviz) |
| [**Matriz Estilizada**](visuals/matriz/) | Matriz com linhas, colunas e valores como a nativa, com seções de colunas configuráveis, hierarquia expansível, subtotais e formatação condicional por célula. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/matriz.pbiviz) |
| [**Pirâmide Segmentada**](visuals/piramide/) | Funil/pirâmide como o nativo, com as barras divididas em segmentos coloridos por um campo de legenda. Tem modo pirâmide espelhada (etária), conectores com taxa de conversão e rótulos de total e %. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/piramide.pbiviz) |
| [**Card Comparativo**](visuals/card-comp/) | Card de KPI com o valor principal em destaque, o período selecionado (medida do calendário) e até 5 comparações com outras medidas (meta, mês anterior, ano anterior), com diferença ou variação %, cores e setas. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/card-comp.pbiviz) |
| [**Barras com Insight**](visuals/barras-rank/) | Barras horizontais com trilho no estilo de ranking: valor e detalhe ao lado (ex.: 27,9% (21)), top N, ordenação por outro campo (ex.: ordem da faixa de tempo de casa), cor com fx e frase de insight automática (maior ou menor valor). | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/barras-rank.pbiviz) |
| [**Exportar Página**](visuals/exportar-pag/) | Botão que exporta a página do relatório para PDF, PNG ou JPG sem configuração do administrador nem certificação: abre a [página de exportação](https://artur-marcolino.github.io/powerbi-custom-visual/exportar/), que captura a aba do relatório, recorta sozinha só a página do relatório (sem menus e painéis) e gera o arquivo no próprio navegador. PDF com várias páginas, nome e rodapé por medida. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/exportar-pag.pbiviz) |
| [**Motivos Expansíveis**](visuals/motivos-exp/) | Motivos principais de uma pesquisa à esquerda e, ao clicar, o detalhamento ao lado, ligado por faixas proporcionais ao valor (ou em acordeão vertical): faixa de composição, % do total e do motivo, pesquisa sem acentos, filtro cruzado por motivo ou detalhamento, insight automático e mais de 190 opções de formatação. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/motivos-exp.pbiviz) |
| [**Big Number**](visuals/big-number/) | Card com o número em destaque, título editável e até 3 comparações (mês anterior, ano anterior, meta), cada uma com sua unidade de diferença (variação %, absoluta ou pontos percentuais), sentido de "melhor" (para cima ou para baixo), cores e valor anterior opcional. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/big-number.pbiviz) |
| [**Tabela de Avaliação**](visuals/tabela-aval/) | Tabela com notas de pesquisa (1 a 5) em estrelas com preenchimento exato: várias medidas (uma coluna por pergunta), nº de respostas, coluna e linha de média, ordenação ao clicar no cabeçalho e cores por faixa de nota. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/tabela-aval.pbiviz) |
| [**Padrões de Saída**](visuals/padroes-saida/) | Destaques e insights de turnover (de pessoas, clientes ou qualquer outro): encontra a regra que descreve as saídas, como *Sem liderança · Até 1 ano de casa · Comercial — 3,5× a taxa média*, e lista os perfis com taxa acima da média (com a Base) ou que concentram as saídas, sempre nos filtros da página. Tem botão de ajuda com a conta passo a passo, guia de medidas para quem desenvolve e formatação completa (fonte, cor, fundo e borda de cada parte). | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/padroes-saida.pbiviz) |
| [**Barras com Base Nominal**](visuals/barras-base/) | Barras empilhadas com legenda e, ao lado, a **base nominal** (tabela com os registros). Clique numa barra, num segmento ou na legenda e a base mostra só aqueles registros; pesquisa, ordenação por coluna e filtro dos outros visuais da página. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/barras-base.pbiviz) |
| [**Botão de Navegação**](visuals/botao-nav/) | Botão bonito para ir a outra página ou abrir um link: ícone, texto e subtítulo, seta animada, degradê, sombras, efeitos de hover e clique, texto e link dinâmicos por medida. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/botao-nav.pbiviz) |
| [**Pop-up Explicativo**](visuals/popup-exp/) | Botão que abre um pop-up por cima do relatório com texto explicativo: títulos, listas, destaques, negrito e itálico; texto fixo ou por medida. Fecha ao clicar fora ou ao tirar o mouse. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/popup-exp.pbiviz) |
| [**Colunas Empilhadas e Linha**](visuals/col-linha/) | Réplica do gráfico nativo de colunas empilhadas e linhas com legenda interativa: botões para mostrar ou esconder cada série ou todas as colunas / linhas, eixo secundário, rótulos de total e formatação completa. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/col-linha.pbiviz) |
| [**Colunas Agrupadas e Linha**](visuals/col-agrup/) | A versão agrupada (clusterizada) do Colunas Empilhadas e Linha: colunas lado a lado, com a mesma legenda interativa, rótulos acima das colunas, eixos por medida, colunas sempre abaixo das linhas, Ano e Mês aninhados e formatação completa. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/col-agrup.pbiviz) |
| [**Matriz Diagnóstica**](visuals/matriz-diag/) | Matriz como a nativa, feita para explorar padrões (ex.: turnover) com linhas e colunas escolhidas por parâmetro de campo: mapa de calor contra uma referência (total geral, mediana, faixa típica, média da própria linha ou metas, mesmo que só algumas diretorias tenham meta) e botão ⓘ que explica o cálculo, nº de saídas entre parênteses (24,2% (18)), base mínima (amostra pequena), pontos de atenção clicáveis, filtro "acima da referência", tendência, pesquisa e ordenação por clique. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/matriz-diag.pbiviz) |
| [**Barras com Comparação**](visuals/barras-comp/) | Barras por categoria com marcadores de comparação (ano anterior, meta), linha de referência, cor por regra (acima/abaixo, sinalizador, gradiente) e barras de baixa confiança hachuradas. Vertical, horizontal ou modo cartão. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/barras-comp.pbiviz) |
| [**Curvas com Incerteza**](visuals/curvas-inc/) | Curvas por coorte (ou qualquer eixo ordenado) em degrau, reta ou suave, com faixa de intervalo, trechos de baixa confiança tracejados, janelas destacadas, marcos com tabela e referência. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/curvas-inc.pbiviz) |
| [**Painel de KPIs**](visuals/painel-kpi/) | Os números de destaque de qualquer página: um bloco por medida com nome, número, linha de detalhe e pílulas de variação (%, diferença, p.p.) coloridas pelo sentido de melhor. Com um eixo de meses, cada bloco ganha um minigráfico; tem medidor de faixas (NPS), título dinâmico e paleta Cockpit. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/painel-kpi.pbiviz) |
| [**Histórico Comparativo**](visuals/hist-comp/) | Colunas por período contra o ano anterior ou a meta (linha tracejada, traço, coluna atrás ou coluna ao lado, com rótulo do valor comparado), rótulos acima ou dentro da coluna sem ficar sob o traço, legenda empilhada ou lado a lado com nomes personalizados, linhas como turnover numa faixa própria (sem eixo duplo), indicadores sob o eixo, seletor de métrica e botões Mensal / Acumulado. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/hist-comp.pbiviz) |
| [**Mapa de Calor**](visuals/mapa-calor/) | Tabela de linhas × períodos com cor pela intensidade (escala perceptual, divergente com negativos), coluna de total com barras, colunas de resumo com variação, grupos que abrem e fecham, vários campos em Linhas ou Colunas aninhados ou um por vez (botões no visual para alternar, como um parâmetro de campo), ordenação ao clicar, várias medidas lado a lado ou uma por vez e cabeçalho fixo ao rolar. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/mapa-calor.pbiviz) |
| [**Painel de NPS**](visuals/nps/) | NPS completo a partir da coluna de nota (ou de promotores e detratores, ou de uma medida pronta): medidor em arco com o progresso na cor da faixa, régua das faixas e meta, pílulas de comparação, detratores · neutros · promotores com a conta, distribuição das notas, tendência com margem de erro e aviso de poucas respostas. | [`.pbiviz`](https://artur-marcolino.github.io/powerbi-custom-visual/downloads/nps.pbiviz) |

<p align="center">
  <img src="visuals/filtro-popup/docs/1-fechado.png" width="300" alt="Botão Abrir Filtros">
  <img src="visuals/filtro-popup/docs/3-aninhado.png" width="300" alt="Pop-up com filtros aninhados">
</p>

## Cockpit de Operações e Estruturas

O **Painel de KPIs**, o **Histórico Comparativo** e o **Mapa de Calor** foram feitos juntos para montar todas as páginas de um cockpit de RH (admissão, efetivação, estruturas, desligamentos, certificações, folha, exames, licenças e horas extras) com **três visuais só**, trocando os campos. O **Painel de NPS** completa o conjunto com o cartão de satisfação. O [Guia do Cockpit](guias/cockpit.md) mostra qual visual usar em cada página, o modelo semântico (tabela de período desconectada, `[Data Ref]`, medidas de janela e de comparação) e como os filtros e parâmetros interagem.

## Neve de Natal (HTML Content)

Para decorar relatórios no fim do ano: o [guia da Neve de Natal](guias/neve-natal/) tem uma medida DAX que faz neve cair, com fundo transparente, no visual **HTML Content**, em qualquer tamanho. Dá para mudar a cor, a velocidade e a intensidade.

## Como importar um visual no Power BI

1. Baixe o arquivo `.pbiviz` na [página de download](https://artur-marcolino.github.io/powerbi-custom-visual/) (ou na pasta `dist/` do visual).
2. No Power BI Desktop: painel **Visualizações → `…` → Importar um visual de um arquivo**.
3. Selecione o `.pbiviz`. O visual aparece no painel de visualizações do relatório.

## Padrão visual

Todos os visuais usam o mesmo padrão: **azul-claro `#6CBEEB`** como cor principal, **azul-marinho `#0F2B45`** para texto e **`#F1F8FD`** para painéis, além das mesmas formas e opções de formatação. Visuais novos devem seguir o **[DESIGN.md](DESIGN.md)**.

## Estrutura do repositório

```
powerbi-custom-visual/
├── visuals/
│   ├── filtro-popup/        # um visual por pasta
│   ├── segmentacao/
│   ├── matriz/
│   ├── piramide/
│   ├── card-comp/
│   ├── barras-rank/
│   ├── exportar-pag/
│   ├── motivos-exp/
│   ├── big-number/
│   ├── tabela-aval/
│   ├── padroes-saida/
│   ├── barras-base/
│   ├── botao-nav/
│   ├── popup-exp/
│   ├── col-linha/
│   ├── col-agrup/
│   ├── matriz-diag/
│   ├── barras-comp/
│   ├── curvas-inc/
│   ├── painel-kpi/
│   ├── hist-comp/
│   ├── mapa-calor/
│   ├── nps/
│   ├── common/              # código compartilhado pelos visuais de gráfico (não é um visual)
│   └── <visual>/
│       ├── src/             # código TypeScript
│       ├── style/           # estilos (LESS)
│       ├── assets/          # ícone
│       ├── docs/            # imagens do README
│       ├── dist/            # .pbiviz pronto para importar
│       ├── capabilities.json
│       ├── pbiviz.json
│       └── README.md
├── guias/                   # guias de montagem (Cockpit de Operações e Estruturas, Neve de Natal)
├── site/                    # página de download (GitHub Pages) e página de exportação (site/exportar)
├── DESIGN.md                # padrão visual (cores, formas, opções) para todos os visuais
└── .github/workflows/       # build de todos os visuais + publicação do site
```

## Desenvolvimento

Requisitos: Node.js 18 ou superior.

```bash
cd visuals/<nome-do-visual>
npm install
npm run lint        # ESLint
npm test            # testes do modelo de dados (visuais que têm)
npm run package     # gera dist/*.pbiviz
npm start           # servidor de desenvolvimento (Developer Visual no Power BI Service)
```

A cada push na `main`, o GitHub Actions instala, valida e empacota todos os visuais e publica a página de download no GitHub Pages com os `.pbiviz` recém-gerados. Para ver o site localmente: `node site/build.mjs` e abra `_site/index.html`.

### Adicionando um novo visual

1. `npx powerbi-visuals-tools new <nome>` dentro de `visuals/` e aplique o padrão do [DESIGN.md](DESIGN.md).
2. Preencha `pbiviz.json` (nome, descrição, autor) e escreva um `README.md` para ele.
3. Rode `npm run package` e faça commit do `dist/*.pbiviz`.
4. Adicione uma linha na tabela de visuais acima, o visual em `site/visuals.json` e o nome da pasta na lista `matrix.visual` de `.github/workflows/build.yml`.

## Licença

[MIT](LICENSE)
