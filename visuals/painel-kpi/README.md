# Painel de KPIs

Um visual para **todos os números de destaque** de um relatório: o cartão de "mês e YTD" da admissão, os três indicadores com minigráfico das estruturas, o NPS com faixas de qualidade, a lista de horas extras. Cada medida em **Valor** vira um bloco com nome, número, linha de detalhe e **pílulas de variação** coloridas pelo sentido de melhor. Com um período em **Eixo**, cada bloco ganha um **minigráfico**. Segue o padrão visual do repositório ([DESIGN.md](../../DESIGN.md)).

O visual é genérico: nenhum nome de medida fica no código. A mesma instância serve para qualquer página, trocando só os campos.

| Mês e YTD com título dinâmico | Minigráficos com eixo de meses |
|---|---|
| ![Admissão](docs/1-admissao.png) | ![Minigráficos](docs/2-minigraficos.png) |

| Medidor de faixas (NPS) e rodapé com link | Lista vertical | Paleta Cockpit (grafite e verde) |
|---|---|---|
| ![NPS](docs/3-nps-medidor.png) | ![Lista vertical](docs/4-lista-vertical.png) | ![Cockpit](docs/5-paleta-cockpit.png) |

| Medidor personalizado: nota de 0 a 10, três faixas com nomes, cores e inícios próprios |
|---|
| ![Medidor personalizado](docs/6-medidor-personalizado.png) |

## Como usar

1. Baixe [`dist/painelKpi.1.0.9.0.pbiviz`](dist/) e importe no Power BI (**Visualizações → `…` → Importar um visual de um arquivo**).
2. Arraste as medidas. Só **Valor** é obrigatório.

| Campo | Tipo | Comportamento |
|---|---|---|
| **Eixo do minigráfico** | Agrupamento | Opcional (ex.: `Calendário[Mês]`). Cada bloco ganha um minigráfico; o número do bloco é o **último ponto preenchido** (ou soma / média, no card **Minigráfico**). As comparações e os detalhes são lidos no mesmo ponto. O eixo vai do primeiro ao último ponto com Valor: meses em que só as comparações têm valor (ex.: o mês seguinte ao último, numa medida de mês anterior) ficam de fora. |
| **Valor** | Medida | Um bloco por medida, até 12. Medida de texto também serve (ex.: `"171 / 17"`). |
| **Detalhe** | Medida | Linha de apoio sob o número. Número sai como `Nome: valor` (ex.: `YTD LY: 2.704`); texto sai como está (ex.: `Foto de nov/26`). |
| **Comparação** | Medida | Valor de comparação (mês anterior, ano anterior, meta). Vira uma pílula `▼ 31,6% vs out/26`. |
| **Texto da comparação** | Medida de texto | Opcional, na **mesma ordem** das comparações (ex.: `"vs " & FORMAT([Data Ref Anterior], "mmm/yy")`). Sem ele, o texto é `vs` + nome do campo. Um texto fixo também pode ser escrito em **Comparações — por campo → Texto da pílula**. |
| **Mês de referência** | Medida | Opcional, na **mesma ordem** das comparações: a data do período comparado (ex.: `[Data Ref Anterior]`, `EDATE ( [Data Ref], -12 )`) ou um texto. Sai no formato de **Comparações → Formato do mês de referência** (padrão `MMM/yy`: *out/26*; aceita também `mmm/yy`). Sem texto escolhido, a pílula fica *vs out/26*; com **Texto da pílula** ou **Texto da comparação**, o mês vem depois: *vs mês anterior · out/26*. |
| **Título dinâmico** | Medida de texto | Opcional. Vale mais que o texto fixo do card **Cabeçalho**. |
| **Dicas de ferramenta** | Medidas | Entram na dica ao passar o mouse no bloco. |

### Detalhes e comparações em cada bloco

Detalhes e comparações vão para os blocos **pela ordem**, enchendo cada bloco com a sua parte: 6 comparações em 3 blocos = 2 por bloco; 3 comparações em 2 blocos = 2 no primeiro e 1 no segundo. Para mandar um campo para outro bloco, use os cards **Comparações — por campo** e **Detalhes — por campo** (opção **Bloco**). Um campo com bloco escolhido não entra na conta da distribuição automática.

### Opções por campo

| Card | Opção | Para quê |
|---|---|---|
| **Blocos — por campo** | Nome no bloco | O nome que aparece em cima do número (ex.: "Contratações" para a medida `Admissões Mês`). Vazio = nome da medida. Vale também na dica e no leitor de tela. |
| | Tamanho do nome | Tamanho da fonte do nome só deste bloco (6 a 40 px). 0 = o tamanho de **Blocos → Tamanho do nome dos blocos**, que vale para todos. |
| | Melhor quando | Maior é melhor / menor é melhor (ex.: líderes sem liderados, horas extras) / neutro. |
| | Visual do bloco | Automático, só o número, número e minigráfico, **medidor de faixas**. |
| | Largura | Quantas colunas da grade o bloco ocupa (ex.: NPS com 2). |
| **Comparações — por campo** | Texto da pílula | O texto ao lado da variação (ex.: "vs mês anterior", "Meta"), sem depender do nome da medida. Vale mais que o **Texto da comparação**. Vazio = automático (o Texto da comparação, ou `vs` + nome do campo). |
| | Bloco | Em qual bloco a pílula aparece. |
| | Cálculo | **Variação %**, **diferença**, **diferença em pontos** (pts; vira p.p. em medida de %), ou o campo **já é a variação** (% ou valor), para quando a medida DAX já faz a conta. |
| | Entre parênteses | O segundo número da pílula: igual ao card **Comparações** (padrão), nada, diferença, variação % ou diferença em pontos. |
| | Melhor quando | Igual ao bloco (padrão), ou outro sentido só para esta comparação. |
| **Detalhes — por campo** | Bloco | Em qual bloco o detalhe aparece. |

### Variação

- **Variação %** = (valor − comparação) ÷ |comparação|. Comparação vazia ou zero: a pílula mostra só o texto, sem número e sem cor.
- **% e absoluto juntos:** em **Comparações → Entre parênteses**, escolha o segundo número. O **Cálculo** é o número principal (com a seta) e o outro fica entre parênteses, com sinal:
  - Cálculo **Variação %** e Entre parênteses **Diferença**: *▼ 31,6% (−75) vs out/26*;
  - Cálculo **Diferença** e Entre parênteses **Variação %**: *▼ 75 (−31,6%) vs out/26*.
  
  Vale para todas as comparações; em **Comparações — por campo** cada uma pode trocar. Não aparece quando o campo **já é a variação** (falta o valor comparado para a outra conta).
- A cor vem do **sentido de melhor**: verde quando melhora, vermelho quando piora, cinza no neutro. A seta (▲ ▼) mostra a direção do número, não se é bom; assim, *▼ 2,8%* em "líderes sem liderados" é verde.
- O texto da pílula nunca usa só a cor: seta, número e "favorável / desfavorável" na dica e no leitor de tela.

### Medidor de faixas

Para índices com faixas (NPS, satisfação, aderência). Cada faixa aparece com a sua cor, cheia até o valor e clara depois dele. O nome da faixa atual fica ao lado do número. Tudo se ajusta no card **Medidor de faixas**:

| Grupo | Opções |
|---|---|
| **Escala e barra** | Mínimo e máximo da escala (padrão −100 a 100), **quantidade de faixas** (1 a 6), espessura da barra, cor do marcador. |
| **Números da escala** | Mostrar, **fonte** (família, tamanho, negrito e itálico) e cor dos números embaixo da barra (mínimo, começo de cada faixa, máximo). As casas decimais seguem os valores (ex.: 8,5). Com números grandes, o do meio que encostaria no vizinho fica de fora (o mínimo e o máximo sempre aparecem). |
| **Nome da faixa** | Mostrar ao lado do número e tamanho. |
| **Faixa 1, Faixa 2…** | **Nome**, **cor** e, da 2ª em diante, o valor em que a faixa **começa**. A 1ª começa no mínimo e a última vai até o máximo. O título do grupo mostra o intervalo (ex.: "Faixa 2 · Aperfeiçoamento (0 a 50)"). |

- O padrão é o do NPS: Crítica, Aperfeiçoamento (começa em 0), Qualidade (50) e Excelência (75).
- O valor que cai no começo de uma faixa conta nela. Exemplo: NPS 50 é Qualidade.
- Ao aumentar a quantidade, as faixas novas dividem o espaço entre a última e o máximo e ganham um nome provisório ("Faixa 5").
- Valores fora de ordem ou fora da escala são ajustados para ficar em ordem e dentro da escala.
- Relatórios feitos com a versão anterior (limites `0;50;75` numa lista) abrem com as mesmas faixas.

Para um cartão de NPS completo, calculado pela coluna de nota (composição, distribuição das notas, tendência com margem de erro), use o [Painel de NPS](../nps/).

### Números

- Saem no **formato da medida** e no idioma do relatório.
- **Unidades automáticas** só a partir de 100 mil: `2.742`, `43.637 h`, `R$ 250 mil`, `R$ 2,97 Mi`. Unidade fixa (mil, milhões, bilhões) ou nenhuma no card **Valor**.
- Porcentagem nunca leva unidade.

## Paletas

No card **Painel → Paleta**:

- **Padrão (azul)**: cores do repositório (`#6CBEEB`, texto `#0F2B45`, blocos `#F1F8FD`).
- **Cockpit (grafite e verde)**: o visual do mockup do Cockpit de Operações.
- **Cores do tema do relatório**: minigráfico e destaques com a primeira cor do tema.

Cada cor do painel segue a paleta até ser trocada; a cor trocada fica fixa mesmo mudando a paleta.

## Modelo semântico e filtros

- O visual lê as medidas **no contexto de filtro do visual**: segmentações, filtros de página e filtros cruzados valem normalmente.
- **Minigráfico e filtro de mês:** se a página filtra um mês, o eixo só terá aquele mês. Para ver o histórico e ainda escolher o mês, use uma tabela de período **desconectada** na segmentação e medidas que leem `[Data Ref]` (ver o [Guia do Cockpit](../../guias/cockpit.md)).
- **Parâmetros de campo** funcionam em Valor, Comparação e Eixo (ex.: trocar o indicador do bloco com uma segmentação).
- Títulos e textos de comparação dinâmicos ("Novembro/26", "vs out/26") são medidas de texto; assim, mudam sozinhos com o filtro.

## Interação e acessibilidade

- Mouse sobre um bloco: dica com o valor, os detalhes, cada comparação (valor comparado e variação) e as dicas de ferramenta. Sobre o minigráfico: linha-guia e dica do ponto.
- Botão direito abre o menu de contexto do Power BI.
- **Teclado:** Tab percorre os blocos; o leitor de tela lê nome, número, faixa, detalhes e variações.
- **Alto contraste:** só as cores do sistema; as variações continuam com seta e texto.
- Mais de 12 valores ou mais de 400 pontos com Valor no eixo: o minigráfico fica com os 400 mais recentes e um aviso discreto aparece no canto (o visual não corta em silêncio).

## Formatação

- **Painel:** paleta, colunas (automático pela largura mínima do bloco), espaços, fundo, borda, sombra, arredondamento, barra de destaque à esquerda (no painel ou em cada bloco), fonte.
- **Cabeçalho:** título fixo, marcador, maiúsculas, tamanho, cor e etiqueta (ex.: `prévia`).
- **Blocos:** estilo cartões ou lista com divisórias, fundo, arredondamento, margem, alinhamento, tamanho, cor e negrito do nome dos blocos (cada bloco pode ter o seu tamanho em **Blocos — por campo**).
- **Valor:** tamanho, diminuir para caber, cor, negrito, unidades, casas decimais, texto quando vazio.
- **Detalhes:** mostrar, tamanho, cor, separador, nome antes do número.
- **Comparações:** pílula ou texto, número entre parênteses (% e absoluto juntos), prefixo, formato do mês de referência, casas decimais da variação e dos pontos, cores de bom / ruim / neutro, valor comparado.
- **Minigráfico:** área, linha ou colunas, cores, altura mínima, espessura, mínimo e máximo, número do bloco com eixo (último ponto, soma, média).
- **Medidor de faixas:** escala, quantidade de faixas, nome, cor e começo de cada faixa, fonte e cor dos números da escala, tamanho do nome da faixa, espessura da barra e cor do marcador.
- **Rodapé:** texto e link (ex.: `↗ Detalhes: NPS – acompanhamento de respostas`).

## Desenvolvimento

O código compartilhado (variações, paletas, números, dica de ferramenta, seleção) fica em [`../common`](../common/). O `npm install` deste visual instala também as dependências do `common`.

```bash
npm install
npm test            # testes do modelo de dados (Jest)
npm run lint        # ESLint (este visual e o common)
npx tsc --noEmit -p .
npm run package     # gera dist/*.pbiviz
```
