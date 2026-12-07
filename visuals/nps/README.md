# Painel de NPS

Um cartão completo de **Net Promoter Score**. Ligue a coluna de **Nota (0 a 10)** e uma contagem de **Respostas** e o visual calcula o resto:

- o **NPS** num medidor em arco, com o nome da faixa (Crítica, Aperfeiçoamento, Qualidade, Excelência) e a meta;
- as **pílulas de comparação** (ex.: "▲ 7 pts vs out/26") e a distância até a meta;
- a **composição**: detratores · neutros · promotores numa barra, com a conta `% promotores − % detratores = NPS`;
- a **tendência** mês a mês, com a margem de erro em volta da linha e a linha da meta;
- a **distribuição das notas** de 0 a 10, agrupadas por detratores, neutros e promotores;
- o **rodapé** com o número de respostas, a margem de erro (95%), um aviso quando há poucas respostas e um link.

O layout se ajusta ao tamanho do visual. Em cartões largos, o medidor fica à esquerda e os gráficos à direita. Em cartões estreitos, tudo fica empilhado, e o que não cabe sai primeiro, do menos para o mais importante. Em cartões baixos, o arco vira uma faixa horizontal.

Segue o padrão visual do repositório ([DESIGN.md](../../DESIGN.md)).

| Cartão completo | Cartão largo |
|---|---|
| ![Cartão completo](docs/1-cartao-completo.png) | ![Cartão largo](docs/2-largo.png) |

| Faixa compacta (só a medida de NPS) | % de promotores e detratores | Poucas respostas, NPS negativo |
|---|---|---|
| ![Faixa compacta](docs/3-faixa-compacta.png) | ![Percentuais](docs/4-percentuais.png) | ![Poucas respostas](docs/5-poucas-respostas.png) |

| Dica na tendência | Cores por faixa | Paleta Cockpit |
|---|---|---|
| ![Dica](docs/6-dica-tendencia.png) | ![Modo faixas](docs/7-modo-faixas.png) | ![Cockpit](docs/8-paleta-cockpit.png) |

## Como usar

1. Baixe [`dist/npsA14A2D52ADAB425DB6C1C5DD1D94AAF9.1.0.0.0.pbiviz`](dist/) e importe no Power BI (**Visualizações → `…` → Importar um visual de um arquivo**).
2. Ligue os campos de **um** destes jeitos, do mais completo ao mais simples:

| Jeito | Campos | O que aparece |
|---|---|---|
| **Pelas notas** (recomendado) | **Nota (0 a 10)** + **Respostas** | Tudo: NPS, composição, distribuição das notas, margem de erro. Os grupos seguem as regras do card **Composição** (promotor a partir de 9, detrator até 6). |
| **Pelos grupos** | **Promotores** + **Detratores** (e **Neutros** ou **Respostas**, se forem contagens) | NPS, composição e margem de erro. Aceita contagens ou percentuais (medidas com formato de %). |
| **NPS pronto** | **NPS** | O número, o medidor, as comparações e a tendência. Aceita −100 a 100 ou uma medida em %. |

Com o NPS pronto e também as notas ou os grupos, o número vem da medida de NPS. A conta da composição só aparece quando as duas fecham.

| Campo | Tipo | Comportamento |
|---|---|---|
| **Período (tendência)** | Agrupamento | Opcional, até 2 níveis (ex.: Ano e Mês). Liga a tendência. O número principal é o do **último período com respostas**; em **Número → Número principal com Período** dá para usar todo o período. Até 120 períodos. |
| **Nota (0 a 10)** | Agrupamento | Opcional. A coluna com a nota de cada resposta (números inteiros). |
| **Respostas** | Medida | Contagem de respostas (`COUNTROWS`). Com Nota, é a contagem de cada nota. |
| **Promotores**, **Neutros**, **Detratores** | Medidas | Opcionais. Contagens ou percentuais. Sem Neutros, os neutros são `Respostas − Promotores − Detratores`. |
| **NPS** | Medida | Opcional. O NPS já calculado. |
| **Comparação** | Medidas | Até 3. NPS de outro período ou referência (mês anterior, ano anterior, média da empresa). Cada uma vira uma pílula com a variação em pontos. A primeira desenha a **trilha da variação** no medidor. |
| **Texto da comparação** | Medidas de texto | Opcionais, na mesma ordem das comparações (ex.: `"vs out/26"`). Sem texto, a pílula usa "vs" + o nome da medida. |
| **Meta** | Medida | Opcional. Marca no medidor e na tendência e vira a pílula "Meta 85 · faltam 3 pts" (ou "✓ Meta 85 atingida"). |
| **Título dinâmico** | Medida de texto | Opcional. Troca o título do cabeçalho. |
| **Dicas de ferramenta** | Medidas | Entram na dica do número e de cada período. A dica de ferramenta de página também funciona. |

### A conta

- **NPS** = `100 × (% promotores − % detratores)`, de −100 a 100.
- **Margem de erro (95%)** = `1,96 × 100 × √((p + d − (p − d)²) / n)`, com `p` e `d` as frações de promotores e detratores e `n` o número de respostas. Aparece no rodapé, na dica e como a sombra em volta da linha da tendência. Com menos de 30 respostas (ajustável em **Rodapé**), o rodapé avisa que o NPS pode variar muito.
- **Faixas** (padrão): até 0 Crítica, 1 a 50 Aperfeiçoamento, 51 a 75 Qualidade, acima de 75 Excelência. O valor do limite fica na faixa de baixo, e a faixa é a do número mostrado (arredondado). Limites, nomes, escala (−100 a 100) e cores ficam no card **Medidor de faixas** (até 5 faixas).
- As **% da composição** são arredondadas pelo maior resto, para somarem sempre 100%. Se as % inteiras não fecharem a conta com o NPS mostrado (ex.: 89% − 6% = 83, mas o NPS é 82), a conta aparece com uma casa a mais: `88,7% − 6,5% = NPS 82`.

### Medidor

- **Arco** ou **faixa horizontal**. No **Automático**, é arco quando cabe e faixa em cartões baixos ou estreitos.
- **Cores do medidor:**
  - **Progresso na cor da faixa atual** (padrão): o trilho é neutro e a parte preenchida tem a cor da faixa do valor. As faixas ficam numa régua fina por fora, cada uma com a sua cor. Assim o medidor de um NPS 82 não fica metade vermelho só porque a escala começa em −100.
  - **Faixas, coloridas até o valor:** cada faixa com a sua cor, cheia até o valor e clara depois.
  - **Faixas inteiras coloridas:** o medidor clássico de faixas, com o marcador no valor.
- **Escala proporcional ao valor** (padrão) ou **faixas do mesmo tamanho** (abre espaço para as faixas de cima, onde costuma estar o NPS).
- **Trilha da variação:** um arco fino por dentro, do valor da 1ª comparação até o valor atual, na cor de subida ou de queda. Só aparece quando é longa o bastante para ser lida.
- O número **anima** do valor anterior para o novo quando um filtro muda o NPS (sem animação se o sistema pede menos movimento).

### Cores

As cores padrão foram validadas para daltonismo (faixas vizinhas e promotores × detratores):

| | Padrão (azul) | Cockpit (grafite e verde) |
|---|---|---|
| Faixas | vermelho, âmbar, azul-claro, azul | vermelho, âmbar, verde-claro, verde |
| Detratores · Neutros · Promotores | vermelho · cinza · azul | vermelho · cinza · verde |

A cor nunca é a única pista: o selo da faixa tem o nome, as pílulas têm seta e sinal, e a composição tem legenda com os nomes.

## Modelo semântico e filtros

Uma tabela de respostas com a data e a nota basta:

```
fNPS   Data, Nota (0 a 10, número inteiro), Unidade, Canal…
       → relacionada a dCalendario[Data] e às dimensões da estrutura
```

```dax
Respostas = COUNTROWS ( fNPS )

-- Opcionais: o próprio visual já calcula com Nota + Respostas.
Promotores = CALCULATE ( [Respostas], fNPS[Nota] >= 9 )
Detratores = CALCULATE ( [Respostas], fNPS[Nota] <= 6 )
NPS = DIVIDE ( [Promotores] - [Detratores], [Respostas] ) * 100

-- Comparações (lidas no período do número principal)
NPS Mês Anterior =
IF ( NOT ISBLANK ( [Respostas] ), CALCULATE ( [NPS], DATEADD ( dCalendario[Data], -1, MONTH ) ) )
NPS Ano Anterior =
IF ( NOT ISBLANK ( [Respostas] ), CALCULATE ( [NPS], SAMEPERIODLASTYEAR ( dCalendario[Data] ) ) )
Texto vs Mês Anterior =
IF ( NOT ISBLANK ( [Respostas] ), "vs " & FORMAT ( EDATE ( MAX ( dCalendario[Data] ), -1 ), "mmm/yy" ) )
Texto vs Ano Anterior =
IF ( NOT ISBLANK ( [Respostas] ), "vs " & FORMAT ( EDATE ( MAX ( dCalendario[Data] ), -12 ), "mmm/yy" ) )
Meta NPS = IF ( NOT ISBLANK ( [Respostas] ), 85 )
```

Ligue `dCalendario[Ano]` e `dCalendario[Mês]` em **Período**, `fNPS[Nota]` em **Nota** e `[Respostas]` em **Respostas**. Depois acrescente as comparações, os textos e a meta.

O `IF ( NOT ISBLANK ( [Respostas] ), … )` deixa a medida vazia nos meses sem respostas. Uma meta fixa ou um texto nunca ficam vazios: sem o `IF`, o Power BI traria todos os meses do calendário, e num calendário longo os meses recentes podiam ficar de fora do limite de 120 períodos. Meses vazios nas pontas não aparecem na tendência.

- **O total vem do Power BI:** o NPS do período inteiro e o de cada mês são calculados a partir das contagens que o próprio Power BI entrega (subtotais da matriz). Nada é somado no visual, então filtros, segmentações e RLS valem do jeito de sempre.
- **Últimos 12 meses até o mês escolhido:** use a tabela de período desconectada e a `[Data Ref]` do [Guia do Cockpit](../../guias/cockpit.md), com `Respostas 12m` no lugar de `Respostas`. O número principal fica sendo o do mês de referência, e a tendência mostra os 12 meses.
- **Comparações de cada período:** as medidas de comparação são lidas no período do número principal. Na dica de cada mês da tendência, entram as comparações daquele mês.
- **Parâmetros de campo** funcionam em Período (ex.: Mês / Trimestre) e nas medidas.
- **Medidas em %:** promotores, detratores e NPS com formato de % são lidos como percentuais (`0,72` vira 72).

## Interação e acessibilidade

- **Dica no número:** NPS, faixa, % e quantidade de promotores, neutros e detratores, respostas, margem de erro, comparações e meta.
- **Clique:**
  - num **mês da tendência**, filtra os outros visuais por aquele período;
  - num **grupo da composição** (ex.: detratores), filtra pelas notas do grupo (0 a 6);
  - numa **coluna da distribuição**, filtra por aquela nota.
- **Ctrl + clique** soma seleções; clique no fundo limpa. O que não está selecionado fica esmaecido.
- **Botão direito** abre o menu de contexto do Power BI (**Analisar**, **Drill through** para uma página de comentários das respostas, por exemplo).
- **Tendência:** a mira acompanha o mouse e mostra a dica do mês mais perto.
- **Teclado:** Tab entra no visual. As setas percorrem o medidor, os grupos da composição, os meses e as notas, com a dica e o leitor de tela. Enter filtra (Ctrl + Enter soma). Esc sai.
- **Leitor de tela:** o visual se apresenta como "NPS 82, faixa Excelência".
- **Alto contraste:** só as cores do sistema. Faixas e colunas viram contornos, e os números continuam visíveis.

## Formatação

| Card | Opções |
|---|---|
| **Geral** | Paleta (Padrão, Cockpit, tema do relatório), fonte, cores do texto, fundo, margem, borda, arredondamento, sombra, barra de destaque à esquerda. |
| **Cabeçalho** | Título, tamanho, negrito, maiúsculas, cor. |
| **Número** | Número principal com Período (último período ou todo o período), tamanho (automático), casas decimais, sinal +, cor, selo da faixa. |
| **Medidor de faixas** | Medidor (automático, arco, faixa, sem medidor), escala, mínimo e máximo, limites e nomes das faixas, cor de cada faixa, cores do medidor (progresso, faixas até o valor, faixas inteiras), cor do trilho, números da escala, espessura, trilha da variação, cor da meta. |
| **Composição** | Mostrar, promotor a partir da nota, detrator até a nota, nomes e cores dos três grupos, casas decimais, a conta, as quantidades. |
| **Comparações** | Mostrar, prefixo do texto, unidade (pts), casas decimais, tamanho, cores de subida, queda e sem mudança. |
| **Tendência** | Mostrar, escala (ajustada aos dados ou a escala inteira), cor e espessura da linha, régua das faixas no eixo, margem de erro, linha da meta, valor do último ponto. |
| **Distribuição das notas** | Mostrar, % sobre as colunas. |
| **Rodapé** | Número de respostas, margem de erro, aviso de poucas respostas, texto e endereço do link, tamanho, cor. |

## Desenvolvimento

O código compartilhado (paletas, números, controles, dica de ferramenta, seleção) fica em [`../common`](../common/). O `npm install` deste visual instala também as dependências do `common`.

```bash
npm install
npm test            # testes do modelo de dados (Jest)
npm run lint        # ESLint (este visual e o common)
npx tsc --noEmit -p .
npm run package     # gera dist/*.pbiviz
```
