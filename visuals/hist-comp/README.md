# Histórico Comparativo

Um visual para **todo histórico por período** de um relatório: admissões mês a mês contra o ano anterior, desligamentos por tipo com o turnover, horas extras com a troca entre horas e valor pago, ausências com o "% abonado" embaixo de cada mês. Colunas por período, a **comparação** (linha tracejada, traço, coluna clara atrás ou coluna ao lado), **linhas numa faixa própria** acima das colunas, **média móvel**, **marcos** em datas, **indicadores** sob o eixo e os botões **Mensal / Acumulado**. Segue o padrão visual do repositório ([DESIGN.md](../../DESIGN.md)).

O visual é genérico: nenhum nome de medida fica no código. A mesma instância serve para qualquer página, trocando só os campos.

| Ano anterior tracejado, ano agrupado sob os meses | Legenda empilhada e turnover numa faixa própria |
|---|---|
| ![Admissões](docs/1-admissoes.png) | ![Legenda e linha](docs/2-legenda-e-linha.png) |

| Seletor de métrica, traço e indicadores | Acumulado (recomeça a cada ano) |
|---|---|
| ![Seletor](docs/3-seletor-e-indicadores.png) | ![Acumulado](docs/4-acumulado.png) |

| Coluna clara atrás e destaque do último mês | Duas medidas lado a lado | Paleta Cockpit |
|---|---|---|
| ![Coluna atrás](docs/5-coluna-atras-e-destaque.png) | ![Lado a lado](docs/6-lado-a-lado.png) | ![Cockpit](docs/7-paleta-cockpit.png) |

| Rótulos da comparação (ano anterior) | Rótulo dentro da coluna, desviando do traço | Nomes personalizados e legenda na cor da série |
|---|---|---|
| ![Rótulos da comparação](docs/8-rotulos-da-comparacao.png) | ![Dentro da coluna](docs/9-rotulos-dentro-e-traco.png) | ![Nomes e legenda](docs/10-nomes-e-legenda.png) |

| Coluna ao lado (ano anterior ao lado do atual) | Coluna ao lado com duas medidas |
|---|---|
| ![Coluna ao lado](docs/11-coluna-ao-lado.png) | ![Coluna ao lado com duas medidas](docs/12-coluna-ao-lado-duas-medidas.png) |

| Média móvel de 3 meses numa faixa logo acima das colunas, com o primeiro e o último valor | Marcos em datas e média de 6 meses tracejada, com o valor dela em cada marco |
|---|---|
| ![Média móvel](docs/13-media-movel.png) | ![Marcos](docs/14-marcos.png) |

## Como usar

1. Baixe [`dist/histComp.1.3.4.0.pbiviz`](dist/) e importe no Power BI (**Visualizações → `…` → Importar um visual de um arquivo**).
2. Arraste os campos. **Eixo** e **Colunas** (ou **Linhas**) são obrigatórios.

| Campo | Tipo | Comportamento |
|---|---|---|
| **Eixo (período)** | Agrupamento | Até 3 níveis. Com **Ano e Mês**, os meses ficam no eixo e o ano aparece agrupado embaixo; o acumulado recomeça a cada ano. Com uma coluna de data só, o acumulado recomeça na virada do ano da data. |
| **Legenda** | Agrupamento | Opcional. Divide as colunas em partes (ex.: Voluntário / Involuntário), empilhadas ou lado a lado. Até 30 itens. |
| **Colunas** | Medida | Uma ou mais. Sem Legenda, várias medidas ficam **empilhadas**, **lado a lado** ou **uma por vez** com o seletor de métrica no cabeçalho. Com Legenda, várias medidas sempre alternam pelo seletor. |
| **Comparação** | Medida | Opcional (ex.: mesmo mês do ano anterior, meta). Pareada com Colunas **pela ordem**: no seletor, cada métrica mostra a sua comparação; lado a lado, cada comparação fica sobre a sua coluna (ou ao lado dela, no estilo **Coluna ao lado**); empilhado, a comparação vale para o total. |
| **Linhas** | Medida | Opcional (ex.: Turnover %). Numa **faixa própria** acima das colunas, cada linha com a sua escala, sem eixo duplo. Pode ir para a escala das colunas quando a unidade é a mesma. |
| **Indicadores** | Medida | Opcional. Uma faixa sob o eixo com o número de cada período (ex.: % abonado). Some no Acumulado. Medida de texto também serve. |
| **Marcos** | Medida | Opcional. Medida de texto com o nome do marco nos períodos que têm um (vazio nos outros), para marcos que vêm do modelo (ex.: uma tabela de eventos). Os marcos também podem ser escritos direto no painel, sem medida. |
| **Dicas de ferramenta** | Medidas | Entram na dica de cada período. A dica de ferramenta de página também funciona. |

### Mensal e Acumulado

- O botão **Acumulado** soma colunas e comparações período a período, recomeçando a cada ano (ou nunca, no card **Mensal / Acumulado**).
- Linhas não acumulam (taxas, percentuais); ligue **Acumular também as linhas** se forem contagens.
- **Ao abrir** escolhe o modo inicial. Desligando os botões, o visual fica fixo no modo escolhido.

### Comparação

| Estilo | Quando usar |
|---|---|
| **Linha tracejada** (padrão) | Ano anterior ao longo do tempo: mostra a tendência das duas séries. |
| **Traço sobre a coluna** | Meta ou referência por período, sem sugerir continuidade. |
| **Coluna clara atrás** | Quando o tamanho da comparação importa tanto quanto o do valor. |
| **Coluna ao lado** | Ano anterior e atual lado a lado, sem uma coluna ficar em cima da outra: a comparação ganha a própria coluna. |

**Coluna ao lado:** em cada período, a coluna da comparação fica à esquerda da coluna que ela compara, a 2px dela, numa versão clara da cor da **Comparação** (a coluna atual continua em destaque). Com duas medidas **lado a lado**, cada uma fica com a sua comparação ao lado, formando pares (com um vão maior entre um par e o outro). Empilhado ou com **Legenda**, a comparação do total vem antes do grupo. A largura do grupo segue **Largura da coluna (% do espaço)** e **Largura máxima da coluna** do card **Colunas**; com **Destacar o último período**, a coluna da comparação também fica mais clara nos períodos anteriores. Rótulos mais largos que a coluna deslizam um pouco para o lado em vez de subir por cima da vizinha.

**Rótulos de dados** (card **Comparação**, desligados por padrão) mostram o valor da comparação em cada período, em cinza e sem negrito para não confundir com o da coluna. Valem para todos os estilos: o número fica logo acima da marca (ponto da linha, traço ou topo da coluna clara ou da coluna ao lado); quando a marca está dentro da coluna, ele vai para cima do rótulo da coluna. Assim o valor da comparação fica sempre por cima e o da coluna sempre mais perto dela.

A dica mostra a **variação** contra a comparação (%, ou p.p. quando a medida é porcentagem), colorida pelo **Melhor quando** do card **Colunas** (ex.: menor é melhor em desligamentos).

### Média móvel

Card **Média móvel** → **Mostrar**. Uma linha com a média móvel dos valores das colunas: em cada período, a média da coluna naquele mês e nos anteriores.

- **Posição:** **Faixa própria acima das colunas** (padrão): a linha fica sempre acima das barras, logo acima delas, sem cruzar com elas, com os rótulos nem com as medidas de **Linhas** (que ficam nas suas faixas, mais acima, ou na escala das colunas). A escala da faixa vai do menor ao maior valor da média, para as subidas e descidas aparecerem. **Altura da faixa (% do gráfico)** (padrão 30%, de 10 a 60) define o espaço; as colunas ficam sempre com pelo menos um terço da altura. **Sobre as colunas (mesma escala)**: a linha passa pelas barras, na escala delas, para comparar a média com o valor de cada mês.
- **Rótulos:** o valor da média no **primeiro e no último** ponto (padrão), **só no último** ou **nenhum**. Na faixa, o número fica acima ou abaixo do ponto, do lado oposto ao da linha que chega nele; sobre as colunas, desvia dos rótulos delas.
- **Valor nos marcos** (ligado): o valor da média no período de cada **marco**, com um ponto na linha e o número ao lado da linha do marco (à direita; perto da borda, à esquerda), para ver como a média estava em cada evento. Se dois números se encostariam, o de um marco fica de fora (o valor continua na dica).

- **Meses na média:** 3 = o mês e os 2 anteriores (de 2 a 36). Com o eixo por trimestre ou por dia, vale o mesmo número de períodos.
- **Calcular sobre:** **Valores das colunas** (padrão) ou a **Comparação** (ex.: a média do ano anterior).
- Coluna empilhada: a média é da altura da coluna (a soma das partes que estão aparecendo; esconder um item na legenda tira ele da conta).
- Colunas **lado a lado** (duas medidas ou itens da legenda agrupados): **uma média para cada coluna**, alinhada com o centro dela, numa versão mais escura da cor da coluna. Cada uma tem o seu item na legenda e na dica e, na faixa própria, a sua faixa (com a sua escala).
- Nos primeiros meses, a linha só começa quando há meses suficientes; ligue **Média parcial nos primeiros meses** para começar já no primeiro, com os meses que existem. Um mês vazio no meio fica fora da conta (como `AVERAGEX`), e um mês sem valor fica sem ponto.
- A linha aparece na legenda (clique para esconder) e na dica de cada período; sobre as colunas, os rótulos delas desviam da linha.
- **Nome na legenda** (vazio = "Média móvel (3 meses)"; lado a lado, seguido do nome da coluna), cor (padrão: a próxima cor livre da paleta; lado a lado, a da coluna), espessura e estilo (contínua, tracejada, pontilhada).
- No **Acumulado** e com o eixo ordenado por valor a média não aparece (não teria sentido).

### Marcos

Card **Marcos**: uma linha vertical num período do eixo, com um texto no alto do gráfico (ex.: "Nova política de benefícios" em março de 2025).

- Em **Marco 1**, escreva a **Data** e o **Texto**. O próximo marco aparece assim que o anterior tem data (até 6).
- A data aceita `03/2026`, `mar/26`, `março de 2026`, `2026-03` ou, num eixo por dia, `15/03/2026`. Ela é comparada com o período do eixo, seja uma coluna de data, **Ano › Mês** ou um texto como `mar/26`. Se o período não está no eixo (fora do filtro, por exemplo), o grupo do marco no painel avisa "(não está no eixo)".
- Cada marco pode ter a sua cor; sem escolha, usa a **Cor** de **Aparência**, onde ficam também espessura, estilo da linha (tracejada por padrão), tamanho e negrito do texto.
- Textos que se encostariam descem uma linha; sem espaço, o texto é encurtado com "…". O texto inteiro aparece na dica do período.
- Marcos do modelo: coloque uma medida de texto no campo **Marcos** (o texto vira o nome do marco naquele período).

### Rótulos

- **Valor da coluna** em todos os períodos quando cabem; quando não cabem, só o último, o maior e o menor (os rótulos da comparação acompanham os mesmos períodos).
- **Posição:** acima da coluna (padrão) ou dentro dela, no topo, no meio ou na base. Dentro, o número nunca fica embaixo do traço ou da linha da comparação: encosta logo abaixo (ou logo acima) da marca. Se a coluna é baixa demais, aquele número vai para cima dela.
- Dentro da coluna só quando **todos os números cabem na largura dela**; senão, todos ficam acima (misturar fica irregular). Para números largos (ex.: `3.410 h`), aumente a **Largura máxima da coluna** no card **Colunas**.
- Em pilhas com duas ou mais partes, o total fica sempre acima; os valores das partes vão dentro delas com **Valor dentro das partes da pilha**, também desviando do traço.
- Dentro da coluna, a cor do texto é automática (escura ou branca, a de maior contraste); desligue **Cor automática dentro da coluna** para escolher uma.
- Acima da coluna, o rótulo também foge do traço e da linha: sobe até não ficar por cima deles.
- As unidades seguem o maior valor do gráfico: `2.742`, `R$ 286 mil`, `R$ 2,97 Mi` (automático só a partir de 100 mil).

## Modelo semântico e filtros

- **Histórico com mês escolhido na segmentação:** se a segmentação de mês filtra o visual, o eixo fica com um mês só. Use uma tabela de período **desconectada** na segmentação e medidas que mostram os últimos 12 meses até a `[Data Ref]` (ver o [Guia do Cockpit](../../guias/cockpit.md)).
- **Parâmetros de campo** funcionam no Eixo (ex.: Mês / Trimestre) e em Colunas.
- O seletor de métrica troca a medida **dentro do visual**, sem filtrar o relatório. Para trocar a medida de vários visuais de uma vez, use um parâmetro de campo numa segmentação.
- Ordenação por valor existe para eixos que não são tempo; com período, mantenha **Ordem do eixo**.

## Interação e acessibilidade

- Mouse sobre um período: faixa de destaque (cor em **Colunas → Fundo ao passar o mouse**) e dica com todas as séries, total, comparação e variação.
- Clique filtra os outros visuais pelo período; com Legenda, clique numa parte filtra o período **e** o item. **Ctrl + clique** soma seleções; clique no fundo limpa. O que não está selecionado fica esmaecido.
- Clique num item da **legenda** esconde ou mostra a série (só neste visual).
- Botão direito abre o menu de contexto do Power BI (**Analisar**, **Drill through**).
- **Teclado:** Tab entra no gráfico, setas percorrem os períodos (com a dica e o leitor de tela), Enter filtra (Ctrl + Enter soma), Esc sai. Botões e legenda funcionam com Tab e Enter.
- **Muitos períodos:** rolagem horizontal, abrindo no período mais recente.
- **Alto contraste:** só as cores do sistema; partes da pilha alternam cheio e vazado.

## Formatação

- **Geral:** paleta (Padrão, Cockpit, tema do relatório), fonte, cores de texto, fundo, margem, borda, arredondamento, sombra.
- **Cabeçalho:** título, tamanho, negrito, maiúsculas, cor.
- **Mensal / Acumulado:** mostrar os botões, modo ao abrir, textos, recomeçar o acumulado, acumular as linhas, cores dos botões.
- **Seletor de métrica:** botões ou lista suspensa (automático: botões até 4 métricas).
- **Colunas:** várias medidas (empilhadas / lado a lado / uma por vez), itens da legenda, cor, largura máxima (padrão 32 px), arredondamento do topo, destaque do último período, fundo ao passar o mouse, melhor quando, ordenação.
- **Séries: nome e cor:** um grupo por série (item da legenda ou medida, comparações e linhas) com o **nome** mostrado na legenda, na dica e no seletor de métrica (vazio = o nome do campo) e a cor, quando ela não vem de outro card.
- **Comparação:** estilo, cor, espessura (linha e traço), marcadores, rótulos de dados e a cor deles.
- **Linhas:** faixa própria ou mesma escala, altura da faixa, rótulos, espessura, marcadores.
- **Média móvel:** mostrar, meses na média, calcular sobre, média parcial, posição (faixa própria acima das colunas ou sobre elas), altura da faixa (% do gráfico), rótulos (primeiro e último, só o último, nenhum), valor nos marcos, nome, cor, espessura, estilo.
- **Marcos:** aparência (cor, espessura, estilo, tamanho e negrito do texto) e até 6 marcos com data, texto e cor.
- **Rótulos de dados:** valor da coluna, posição (acima ou dentro: topo, meio, base), valores das partes da pilha, fonte, cor, cor dentro da coluna, unidades, casas decimais.
- **Legenda:** mostrar, posição, tamanho da fonte, **texto na cor da série** (em seminegrito, para cores claras continuarem legíveis) ou uma cor só.
- **Indicadores, Eixo X, Eixo Y** (desligado por padrão: os rótulos já dão os números).

## Desenvolvimento

O código compartilhado (variações, paletas, números, controles, dica de ferramenta, seleção, teclado) fica em [`../common`](../common/). O `npm install` deste visual instala também as dependências do `common`.

```bash
npm install
npm test            # testes do modelo de dados (Jest)
npm run lint        # ESLint (este visual e o common)
npx tsc --noEmit -p .
npm run package     # gera dist/*.pbiviz
```
