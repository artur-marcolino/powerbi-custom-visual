# Mapa de Calor

Uma tabela de **linhas × períodos** com cor de fundo pela intensidade, para todas as páginas do relatório. Serve para horas extras por área e mês, ausências por diretoria, exames por tipo, saldo de quadro por área e estrutura por unidade. A tabela traz:

- uma **coluna de total** (ex.: "Total 12m") com barras;
- colunas de **resumo** com seta e cor (ex.: "% vs ano anterior");
- **grupos que abrem e fecham** (Diretoria › Área);
- **vários campos em Linhas ou Colunas**, aninhados ou **um por vez**, com botões no visual para alternar (como um parâmetro de campo);
- **ordenação** clicando no título da coluna;
- o **seletor de métrica** no cabeçalho.

Segue o padrão visual do repositório ([DESIGN.md](../../DESIGN.md)).

O visual é genérico: nenhum nome de medida fica no código. A mesma instância serve para qualquer página, trocando só os campos.

| 12 meses, total com barras e variação | Grupos que abrem e fecham |
|---|---|
| ![Horas extras](docs/1-horas-extras.png) | ![Hierarquia](docs/2-hierarquia.png) |

| Sem Colunas: cada medida é uma coluna | Valores negativos (zero no meio) |
|---|---|
| ![Medidas como colunas](docs/3-medidas-como-colunas.png) | ![Divergente](docs/4-divergente.png) |

| Ordenar e dica | Duas medidas lado a lado | Paleta Cockpit |
|---|---|---|
| ![Ordenar e dica](docs/5-ordenar-e-dica.png) | ![Lado a lado](docs/6-lado-a-lado.png) | ![Cockpit](docs/7-paleta-cockpit.png) |

| Vários campos em Linhas, um por vez: os botões trocam Área, Cargo e Unidade |
|---|
| ![Um por vez](docs/8-um-por-vez.png) |

## Como usar

1. Baixe [`dist/mapaCalor.1.1.1.0.pbiviz`](dist/) e importe no Power BI (**Visualizações → `…` → Importar um visual de um arquivo**).
2. Arraste os campos. **Linhas** e **Valores** são obrigatórios.

| Campo | Tipo | Comportamento |
|---|---|---|
| **Linhas** | Agrupamento | Um ou mais campos (até 6). Vários campos ficam **aninhados** (ex.: Diretoria e Área; os grupos abrem e fecham na seta e **Níveis abertos ao abrir** decide como a tabela aparece) ou **um por vez**, com botões para alternar (ver [Vários campos](#vários-campos-aninhados-ou-um-por-vez)). |
| **Colunas (período)** | Agrupamento | Opcional, até 4 campos. Aninhados: com **Ano e Mês**, o ano aparece agrupado sobre os meses. Também podem ficar **um por vez** (ex.: Mês ou Trimestre). Sem Colunas, cada medida de Valores vira uma coluna (tabela de indicadores por área). Até 60 períodos. |
| **Valores** | Medida | Uma ou mais. Com Colunas, várias medidas ficam **uma por vez** (seletor no cabeçalho) ou **lado a lado** (período × medida). |
| **Resumo** | Medida | Opcional. Medidas da linha inteira, à direita do total (ex.: "% vs ano anterior", "% abonado"). |
| **Dicas de ferramenta** | Medidas | Entram na dica de cada célula. A dica de ferramenta de página também funciona. |

### Vários campos: aninhados ou um por vez

A primeira opção do card **Linhas** é **Vários campos em Linhas**. Com dois ou mais campos em Linhas, ela decide como eles aparecem. No card **Colunas**, **Vários campos em Colunas** faz o mesmo.

- **Aninhados** (padrão): hierarquia, como sempre. Em Linhas, grupos que abrem e fecham (Diretoria › Área). Em Colunas, o ano sobre os meses.
- **Um por vez (botões para alternar)**: aparece um campo só. Botões no cabeçalho do visual trocam o campo (ex.: **Área | Cargo | Unidade**), como um parâmetro de campo, mas sem criar nada no modelo.
  - Os botões seguem o estilo do seletor de métrica (card **Medidas e seletor**: botões ou lista suspensa).
  - A troca usa o drill do Power BI: o visual pede a consulta só com o campo escolhido. Totais, percentuais e médias saem calculados pelo modelo, como numa matriz.
  - O aninhamento continua disponível: os ícones de drill do cabeçalho do Power BI funcionam. **Expandir tudo um nível abaixo** abre o próximo campo dentro do escolhido.
  - Linhas e Colunas são independentes: dá para alternar as linhas e deixar Ano e Mês aninhados nas colunas.
  - A troca vale só dentro do visual, sem filtrar os outros visuais. Para trocar o campo de vários visuais juntos, use um parâmetro de campo com uma segmentação.

Limitações do modo um por vez:

- Ao ligar o modo, a tabela volta ao primeiro campo.
- O visual guarda a lista de campos no relatório. Ao incluir, tirar ou reordenar campos, ele confere a lista de novo, e a tabela pode recarregar uma vez.
- Cada passo entre campos vizinhos é uma consulta. Ir do primeiro ao terceiro campo leva duas.
- Onde o Power BI não oferece drill para visuais personalizados, os campos ficam aninhados e os botões não aparecem.

### Cores

- **Calor** (padrão dos Valores): uma cor só, do claro ao escuro, misturada num espaço de cor perceptual (os degraus parecem iguais ao olho).
  - **Escala de cor** escolhe a referência:
    - **tabela inteira**: por medida e por nível da hierarquia (pais com pais, filhos com filhos);
    - **cada linha**;
    - **cada coluna**.
  - Abrir um grupo não muda as cores das outras linhas.
- **Negativos** (ex.: saldo de admissões − desligamentos): quando há valores dos dois lados do zero, a escala vira divergente. Os negativos ganham a outra cor e o zero fica num cinza neutro. Dá para desligar.
- **Total e Resumo** têm escala própria: o total da linha é muito maior que cada mês e apagaria o resto.
- A **linha de total** fica fixa embaixo (ou em cima), sem cor de fundo.
- A **legenda** "Menor ▭ Maior" aparece quando todas as colunas de calor usam as mesmas cores.

### Estilo por medida

No card **Por medida**, cada medida de Valores e de Resumo tem:

| Opção | Valores |
|---|---|
| **Estilo** | Automático, **Cor de fundo** (calor), **Barra**, **Variação** (seta e cor), **Só o número**. |
| **Melhor quando** | Na variação: maior é melhor, menor é melhor (ex.: horas extras, ausências) ou neutro. |
| **Cor do maior valor** | Uma cor por medida (ex.: desligamentos em laranja). A ponta clara vira um tom da mesma cor. |

No automático:

- Valores usam calor.
- No Resumo, uma medida vira **variação** quando o nome tem "var", "vs", "YoY", "Δ" ou "cresc", ou quando há valores negativos. Senão, mostra só o número.
- A **coluna de total** tem o estilo dela no card **Totais**: barra (padrão), calor ou só o número.

### Números

- As unidades seguem o maior valor da medida na tabela: `1.791`, `R$ 108 mil`, `R$ 1,16 Mi`. O automático só abrevia a partir de 100 mil.
- A dica mostra o valor exato.
- A variação mostra o sinal (`+12,4%`, `−8,1%`) e a seta. A cor diz se é bom ou ruim, mas nunca sozinha: seta e sinal dizem o mesmo.

## Modelo semântico e filtros

- **Coluna de total e linha de total:** vêm dos totais da própria matriz do Power BI. Assim respeitam medidas não aditivas (percentuais, médias, contagens distintas), sem soma feita pelo visual. Para um "Total YTD" diferente da soma dos períodos visíveis, troque o título em **Totais** e use uma medida que calcule o acumulado no contexto de total.
- **Resumo** é avaliado na linha inteira, no mesmo contexto do total. Uma medida `% vs ano anterior` com `DIVIDE([Atual] - [Ano anterior], [Ano anterior])` sai certa em cada linha e no total geral.
- **Mês escolhido na segmentação:** se a segmentação de mês filtra o visual, a tabela fica com uma coluna só. Para mostrar os últimos 12 meses até o mês escolhido, use a tabela de período **desconectada** e a `[Data Ref]` (ver o [Guia do Cockpit](../../guias/cockpit.md)).
- **Parâmetros de campo** funcionam em Linhas (ex.: Área / Cargo / Unidade), em Colunas e em Valores. Para trocar o campo só neste visual, sem parâmetro nem segmentação, use **Um por vez** (ver [Vários campos](#vários-campos-aninhados-ou-um-por-vez)).
- O seletor de métrica e a ordenação valem só **dentro do visual**, sem filtrar o relatório. Grupos abertos ou fechados também. Ao mudar **Níveis abertos ao abrir**, todos os grupos voltam ao padrão.

## Interação e acessibilidade

- **Mouse sobre uma célula:** destaca a linha e o título da coluna. A dica mostra todas as medidas do período e as dicas de ferramenta.
- **Clique numa célula** filtra os outros visuais pela linha **e** pelo período. Clique no nome da linha filtra só pela linha.
- **Ctrl + clique** soma seleções; clique no fundo limpa. O que não está selecionado fica esmaecido.
- **Ordenar:** clique no título da coluna. Na coluna de números a ordem é maior primeiro, depois menor primeiro, depois a ordem do modelo. No título da primeira coluna, A–Z, depois Z–A. A ordem vale dentro de cada grupo.
- **Grupos:** clique na seta (ou duplo clique no nome) abre e fecha o grupo.
- **Botões de campo** (modo um por vez): clique troca o campo de Linhas ou de Colunas. Pelo teclado, funcionam como o seletor de métrica.
- **Botão direito** abre o menu de contexto do Power BI (**Analisar**, **Drill through**).
- **Teclado:**
  - Tab entra na tabela e as setas percorrem as células, com a dica e o leitor de tela.
  - Home, End, Page Up e Page Down também funcionam.
  - Enter filtra (Ctrl + Enter soma).
  - Espaço no nome da linha abre ou fecha o grupo.
  - Seta para cima até os títulos e Enter ordena.
  - Esc sai.
- **Tabela grande:** o cabeçalho e a primeira coluna ficam fixos ao rolar, e a linha de total também.
  - Com **Esticar até a largura do visual**, as colunas crescem para ocupar o espaço.
  - Quando falta espaço, as colunas encolhem até o número caber, e os títulos quebram em duas linhas antes de a tabela rolar.
- **Alto contraste:** só as cores do sistema; as células de calor viram contornos e os números continuam visíveis.

## Formatação

| Card | Opções |
|---|---|
| **Geral** | Paleta (Padrão, Cockpit, tema do relatório), fonte, cores de texto, fundo, margem, borda, arredondamento, sombra. |
| **Cabeçalho** | Título, tamanho, negrito, maiúsculas, cor. |
| **Medidas e seletor** | Várias medidas (automático, lado a lado, uma por vez), estilo do seletor (botões ou lista suspensa) e cores dos botões. Valem também para os botões de campo do modo um por vez. |
| **Células** | Escala de cor, cores do menor e do maior valor, negativos com outra cor, mostrar os números, tamanho, unidades, casas decimais, texto da célula vazia, espaço entre as células, arredondamento, cores da variação favorável e desfavorável. |
| **Por medida** | Estilo, melhor quando e cor de cada medida. |
| **Totais** | Coluna de total (título, estilo, cor das barras) e linha de total (título, em cima ou embaixo, fundo). |
| **Linhas** | Vários campos em Linhas (aninhados ou um por vez), níveis abertos ao abrir, fonte, cor, largura da primeira coluna, altura da linha, recuo por nível, grupos em negrito, cor da linha sob o mouse. |
| **Colunas** | Vários campos em Colunas (aninhados ou um por vez), fonte, cor, maiúsculas, ano agrupado, largura mínima, esticar até a largura do visual, ordenar ao clicar. |
| **Legenda de cores** | Mostrar, posição, textos do menor e do maior, fonte, cor. |

## Desenvolvimento

O código compartilhado (paletas, números, controles, dica de ferramenta, seleção) fica em [`../common`](../common/). O `npm install` deste visual instala também as dependências do `common`.

```bash
npm install
npm test            # testes do modelo de dados e das cores (Jest)
npm run lint        # ESLint (este visual e o common)
npx tsc --noEmit -p .
npm run package     # gera dist/*.pbiviz
```
