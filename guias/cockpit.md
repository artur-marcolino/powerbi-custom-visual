# Guia do Cockpit de Operações e Estruturas

Como montar as páginas do Cockpit (Admissão, Efetivação, Estruturas, Desligamentos, Certificações, Folha de Pagamento, Exames, Licenças e Ausências, Horas Extras) com **três visuais que servem para todas as páginas**, mais o **Painel de NPS** para o cartão de satisfação. Junto com eles entram alguns visuais que já existiam no repositório. O guia mostra também o modelo semântico e as medidas DAX que fazem tudo funcionar com os filtros.

## Os visuais do Cockpit

As páginas do mockup repetem três padrões, e o cartão de NPS é um quarto. Cada padrão virou **um** visual genérico: nenhum nome de medida fica no código, e a mesma instância serve em qualquer página trocando só os campos.

| Padrão no mockup | Visual | O que ele resolve |
|---|---|---|
| Cartões de número com mês, YTD, variações e minigráfico; listas de indicadores | [**Painel de KPIs**](../visuals/painel-kpi/) | Um bloco por medida, com detalhe, pílulas de variação coloridas pelo "melhor quando", minigráfico de 12 meses e medidor de faixas. Grade, linha ou lista vertical. |
| Colunas mês a mês contra o ano anterior, partes por tipo, taxa por cima, "% abonado" embaixo, Mensal / Acumulado | [**Histórico Comparativo**](../visuals/historico-comparativo/) | Colunas por período com a comparação (tracejado, traço ou coluna atrás), linhas numa faixa própria (sem eixo duplo), indicadores sob o eixo, seletor de métrica e acumulado que recomeça a cada ano. |
| Tabelas por área × mês com cor, total e variação | [**Mapa de Calor**](../visuals/mapa-calor/) | Tabela linhas × períodos com cor pela intensidade, coluna de total com barras, resumo com seta e cor, grupos que abrem e fecham, ordenação e seletor de métrica. |
| Cartão de NPS (Índice de Satisfação) com faixas, meta e link para o acompanhamento | [**Painel de NPS**](../visuals/nps/) | NPS calculado pela coluna de nota: medidor em arco com o progresso na cor da faixa e a meta, pílulas de comparação, detratores · neutros · promotores com a conta, distribuição das notas, tendência com margem de erro e aviso de poucas respostas. |

Em todos eles, a **Paleta** do card **Geral** tem a opção **Cockpit (grafite e verde)**, igual ao mockup. A **Padrão (azul)** segue o [DESIGN.md](../DESIGN.md), e **Cores do tema do relatório** usa o tema. Toda cor continua editável.

### O que já existe no repositório

| Padrão no mockup | Visual |
|---|---|
| Barra de filtros no topo (Período, Diretoria, Unidade…) | [Segmentação Estilizada](../visuals/segmentacao/) (estilo suspenso ou blocos) ou [Filtro em Pop-up](../visuals/filtro-popup/) para muitos filtros. O "Limpar filtros" é o botão nativo **Limpar todas as segmentações**. |
| Barras horizontais de ranking e alertas (motivos, áreas com mais casos) | [Barras com Insight](../visuals/barras-ranking/) |
| Navegação lateral entre as páginas | [Botão de Navegação](../visuals/botao-navegacao/) ou o navegador de páginas nativo |
| Explicação de um indicador ("como é calculado") | [Pop-up Explicativo](../visuals/popup-explicativo/) |
| Exportar a página | [Exportar Página](../visuals/exportar-pagina/) |
| Títulos de página e de seção | Caixa de texto nativa |

## Montagem sugerida por página

Os campos abaixo são exemplos. Os nomes das medidas são os do modelo da próxima seção.

| Página | Painel de KPIs | Histórico Comparativo | Mapa de Calor |
|---|---|---|---|
| **Admissão · Visão Executiva** | Admissões no mês e YTD com detalhe "YTD LY" e pílulas vs mês anterior e vs ano anterior. | Admissões 12m nas Colunas, Admissões 12m LY na Comparação. | Diretoria › Área × mês. |
| **Admissão · Operacional** | Vagas abertas, tempo médio de contratação (menor é melhor), % no prazo. | Admissões por tipo de vaga na Legenda. | Recrutador ou unidade × mês, com o resumo % vs LY. |
| **Efetivação** | Efetivados, % de efetivação (medidor de faixas, se houver metas por faixa). | Efetivações com a taxa em Linhas. | Área × mês com % de efetivação. |
| **Estruturas · Visão Executiva** | Ativos, líderes, líderes sem liderados (menor é melhor), com minigráfico de 12 meses. | Ativos fim de mês (Colunas) e span de controle (Linhas). | Unidade sem Colunas: Ativos (barra), Admissões, Desligamentos, Turnover, cada medida uma coluna. |
| **Desligamentos** | Desligamentos, turnover e % voluntário, com "menor é melhor". | Desligamentos com Tipo na Legenda, LY na Comparação, Turnover em Linhas. | Área × mês com o turnover; Saldo (admissões − desligamentos) em escala divergente. |
| **Certificações** | Certificados válidos, vencendo em 30 dias, % em dia (medidor de faixas). | Certificações emitidas por mês. | Certificação × área com % em dia. |
| **Folha de Pagamento** | Folha do mês, YTD, custo médio por colaborador. | Folha 12m contra LY; Valor e Encargos com o seletor de métrica. | Diretoria › Área × mês, unidades em mil ou Mi. |
| **Exames · Salu** | Exames realizados, % no prazo, pendentes. | Exames por tipo na Legenda. | Tipo de exame × mês com o resumo % no prazo. |
| **Licenças e Ausências** | Dias de ausência, % abonado, afastados hoje. | Dias de ausência (Colunas) e % abonado (Indicadores). | Diretoria › Área × mês, resumo % abonado. |
| **Horas Extras** | Horas e valor no mês com "menor é melhor"; lista vertical por área. | Horas e Valor pago nas Colunas (seletor de métrica), comparações pareadas, % abonado nos Indicadores. | Área × mês com Horas e Valor no seletor, Total 12m e % vs ano anterior. |

## Modelo semântico

Um esquema em estrela, com uma tabela de período **desconectada** para a segmentação de mês:

```
dCalendario (tabela de datas, marcada como tabela de datas)
    Data, Ano, Mês (abreviado, ordenado por Nº do Mês), Nº do Mês, Fim do Mês
dEstrutura   Diretoria › Gerência › Área, Unidade
dColaborador Matrícula, Cargo, Liderança, Admissão, Desligamento…
fAdmissoes, fDesligamentos, fHorasExtras, fAusencias, fExames, fFolha, fCertificacoes
    → relacionadas a dCalendario (data do fato) e a dEstrutura / dColaborador

dPeriodoRef (desconectada: sem relacionamento)
    Fim do Mês, Rótulo (ex.: "nov/26")
```

### Por que a tabela de período desconectada

O mockup tem uma segmentação de mês e, ao mesmo tempo, mostra os **últimos 12 meses** no histórico, nos minigráficos e nas tabelas. Se a segmentação filtrasse o `dCalendario`, o histórico ficaria com um mês só. Com `dPeriodoRef` desconectada:

- a segmentação só **informa** o mês de referência (`[Data Ref]`);
- as medidas decidem a janela (mês, YTD, 12 meses) a partir dele;
- o eixo dos visuais continua sendo o `dCalendario`, que segue filtrado só pelo que importa.

```dax
dPeriodoRef =
DISTINCT (
    SELECTCOLUMNS (
        dCalendario,
        "Fim do Mês", dCalendario[Fim do Mês],
        "Rótulo", FORMAT ( dCalendario[Fim do Mês], "mmm/yy" )
    )
)
```

Ordene `Rótulo` por `Fim do Mês`. Use a segmentação com **seleção única**.

### Data de referência

```dax
Data Ref =
VAR escolhido = SELECTEDVALUE ( dPeriodoRef[Fim do Mês] )
VAR ultimoComDado = CALCULATE ( MAX ( fAdmissoes[Data] ), REMOVEFILTERS ( dCalendario ) )
RETURN COALESCE ( escolhido, EOMONTH ( ultimoComDado, 0 ) )

Data Ref Anterior = EOMONTH ( [Data Ref], -1 )
```

Sem nada escolhido, vale o último mês com dados.

### Medidas por janela

A mesma base (`[Admissões] = COUNTROWS ( fAdmissoes )`) em cada janela. `KEEPFILTERS` cruza a janela com o contexto do visual. Assim, a mesma medida serve ao total e aos períodos:

- num mês do eixo, sai o valor daquele mês, ou vazio fora da janela;
- no total da linha, sai a janela inteira.

```dax
Admissões Mês =
VAR fim = [Data Ref]
RETURN CALCULATE ( [Admissões], REMOVEFILTERS ( dCalendario ),
    DATESBETWEEN ( dCalendario[Data], EOMONTH ( fim, -1 ) + 1, fim ) )

Admissões Mês Anterior =
VAR fim = [Data Ref Anterior]
RETURN CALCULATE ( [Admissões], REMOVEFILTERS ( dCalendario ),
    DATESBETWEEN ( dCalendario[Data], EOMONTH ( fim, -1 ) + 1, fim ) )

Admissões YTD =
VAR fim = [Data Ref]
RETURN CALCULATE ( [Admissões], REMOVEFILTERS ( dCalendario ),
    DATESBETWEEN ( dCalendario[Data], DATE ( YEAR ( fim ), 1, 1 ), fim ) )

Admissões YTD LY =
VAR fim = EDATE ( [Data Ref], -12 )
RETURN CALCULATE ( [Admissões], REMOVEFILTERS ( dCalendario ),
    DATESBETWEEN ( dCalendario[Data], DATE ( YEAR ( fim ), 1, 1 ), fim ) )

-- Histórico, minigráficos e Mapa de Calor: os 12 meses até a Data Ref
Admissões 12m =
VAR fim = [Data Ref]
VAR ini = EOMONTH ( fim, -12 ) + 1
RETURN CALCULATE ( [Admissões], KEEPFILTERS ( DATESBETWEEN ( dCalendario[Data], ini, fim ) ) )

-- Mesmo período do ano anterior, mês a mês (Comparação do Histórico)
Admissões 12m LY =
VAR fim = [Data Ref]
VAR ini = EOMONTH ( fim, -12 ) + 1
RETURN CALCULATE (
    CALCULATE ( [Admissões], SAMEPERIODLASTYEAR ( dCalendario[Data] ) ),
    KEEPFILTERS ( DATESBETWEEN ( dCalendario[Data], ini, fim ) )
)

% vs Ano Anterior = DIVIDE ( [Admissões 12m] - [Admissões 12m LY], [Admissões 12m LY] )
```

Com `Ano` e `Mês` do `dCalendario` no eixo (ou nas Colunas do Mapa de Calor), os meses fora da janela ficam vazios e somem. A coluna de total do Mapa de Calor mostra a soma da janela inteira (Total 12m), calculada pelo próprio Power BI. Por isso percentuais e médias saem certos no total.

### Textos das comparações

O jeito mais simples de mostrar o mês comparado é pôr a **data** em **Mês de referência** do Painel de KPIs, na mesma ordem das comparações: `[Data Ref Anterior]` para o mês anterior e uma medida como `Data Ref LY = EDATE ( [Data Ref], -12 )` para o mesmo mês do ano anterior. A pílula sai *vs out/26*, ou *vs mês anterior · out/26* quando a comparação tem um **Texto da pílula** escolhido no painel.

Para um texto livre, o Painel de KPIs aceita também uma medida de texto por comparação, na mesma ordem:

```dax
Texto vs Mês Anterior = "vs " & FORMAT ( [Data Ref Anterior], "mmm/yy" )
Texto vs Ano Anterior = "vs " & FORMAT ( EDATE ( [Data Ref], -12 ), "mmm/yy" )
Título Admissão = "Admissões · " & FORMAT ( [Data Ref], "mmmm/yyyy" )
Foto = "Foto de " & FORMAT ( [Data Ref], "mmm/yy" )
```

### Fotos (estoque) em vez de fluxo

Ativos, líderes e afastados são **fotos** de uma data, não somas do mês. Conte quem está ativo no fim do mês:

```dax
Ativos =
VAR fim = MAX ( dCalendario[Data] )
RETURN CALCULATE ( COUNTROWS ( dColaborador ),
    dColaborador[Admissão] <= fim,
    OR ( ISBLANK ( dColaborador[Desligamento] ), dColaborador[Desligamento] > fim ) )

Ativos na Data Ref =
VAR ref = [Data Ref]
RETURN CALCULATE ( [Ativos], REMOVEFILTERS ( dCalendario ), dCalendario[Data] = ref )
```

No minigráfico e no histórico, use `[Ativos]` com o eixo de meses e a janela de 12 meses. No Painel de KPIs, deixe **Número do bloco com Eixo** em **Último ponto preenchido** (o padrão, no card **Minigráfico**). Assim o número é a foto do mês de referência.

### Taxas

```dax
Turnover = DIVIDE ( [Desligamentos], AVERAGEX ( VALUES ( dCalendario[Fim do Mês] ), [Ativos] ) )
% Abonado = DIVIDE ( [Dias Abonados], [Dias de Ausência] )
```

No Histórico, taxas vão em **Linhas** (faixa própria) ou em **Indicadores**. Taxas não acumulam no modo Acumulado, a menos que se peça.

### NPS

O Painel de NPS calcula tudo com a **Nota** de cada resposta e uma contagem. Com a janela de 12 meses até a `[Data Ref]`, o número principal é o do mês de referência e a tendência mostra os 12 meses:

```dax
Respostas = COUNTROWS ( fNPS )

Respostas 12m =
VAR fim = [Data Ref]
VAR ini = EOMONTH ( fim, -12 ) + 1
RETURN CALCULATE ( [Respostas], KEEPFILTERS ( DATESBETWEEN ( dCalendario[Data], ini, fim ) ) )

NPS =
DIVIDE ( CALCULATE ( [Respostas], fNPS[Nota] >= 9 ) - CALCULATE ( [Respostas], fNPS[Nota] <= 6 ), [Respostas] ) * 100

-- Comparações e textos: vazios fora da janela, para não trazer os outros meses do calendário
NPS Mês Anterior =
IF ( NOT ISBLANK ( [Respostas 12m] ), CALCULATE ( [NPS], DATEADD ( dCalendario[Data], -1, MONTH ) ) )
NPS Ano Anterior =
IF ( NOT ISBLANK ( [Respostas 12m] ), CALCULATE ( [NPS], SAMEPERIODLASTYEAR ( dCalendario[Data] ) ) )
Texto NPS vs Mês =
IF ( NOT ISBLANK ( [Respostas 12m] ), "vs " & FORMAT ( EDATE ( MAX ( dCalendario[Data] ), -1 ), "mmm/yy" ) )
Texto NPS vs Ano =
IF ( NOT ISBLANK ( [Respostas 12m] ), "vs " & FORMAT ( EDATE ( MAX ( dCalendario[Data] ), -12 ), "mmm/yy" ) )
Meta NPS = IF ( NOT ISBLANK ( [Respostas 12m] ), 85 )
```

No visual: `Ano` e `Mês` do `dCalendario` em **Período**, `fNPS[Nota]` em **Nota**, `[Respostas 12m]` em **Respostas**, as duas comparações em **Comparação**, os dois textos em **Texto da comparação** e `[Meta NPS]` em **Meta**. O link "↗ Deep dive" do mockup fica em **Rodapé → Texto do link** e **Link**. Detalhes no [README do Painel de NPS](../visuals/nps/).

## Filtros e interação

- **Segmentações de estrutura** (Diretoria, Unidade, Cargo) filtram tudo normalmente: todos os visuais respeitam o contexto.
- **Segmentação de mês** (`dPeriodoRef`) não filtra nada sozinha; as medidas leem a `[Data Ref]`. Para sincronizar o mês entre páginas, use **Exibir → Sincronizar segmentações**.
- **Clique nos visuais:**
  - Clicar num mês do Histórico ou numa célula do Mapa de Calor filtra os outros visuais por aquele mês e linha.
  - As medidas com `KEEPFILTERS` respeitam esse clique: os KPIs de 12 meses passam a mostrar só aquele mês.
  - Se a ideia é que o KPI fique fixo, use **Formatar → Editar interações** e desligue o filtro do Histórico sobre o Painel de KPIs. Outra opção é usar no KPI as medidas com `REMOVEFILTERS ( dCalendario )`.
- **Parâmetros de campo:**
  - Para trocar a medida de **vários** visuais juntos (ex.: Horas ↔ Valor em toda a página), crie um parâmetro de campo e coloque-o em Valores ou Colunas.
  - Para trocar só dentro de um visual, o seletor de métrica dele já basta e não filtra o relatório.
- **Drill through:** botão direito num período do Histórico ou numa célula do Mapa de Calor abre o menu do Power BI com aquele mês (e linha): Analisar e Drill through para uma página de detalhe.
- **Painel de NPS:** clicar num mês da tendência, num grupo da composição (ex.: detratores) ou numa nota filtra os outros visuais por aquele mês ou pelas notas. Uma tabela de comentários das respostas na mesma página mostra só os detratores com um clique.
- **Dica de ferramenta de página:** o Histórico e o Mapa de Calor passam a identidade do ponto. Uma página de dica (ex.: lista dos colaboradores) funciona em cima de um mês ou de uma célula. No Painel de KPIs, os blocos são medidas e mostram a dica com os campos de Dicas de ferramenta.

## Do simples ao completo

1. **Simples:** medidas diretas (`[Admissões]`) e o `dCalendario` filtrado pela segmentação. O Histórico mostra os meses do filtro; o Mapa de Calor, a tabela do período escolhido.
2. **Intermediário:** `dPeriodoRef` desconectada, `[Data Ref]` e as medidas de janela (mês, YTD, 12m, LY). Assim, o mês escolhido não esvazia o histórico.
3. **Completo:**
   - textos dinâmicos nas pílulas e títulos;
   - fotos de estoque;
   - parâmetros de campo para trocar métricas e dimensões;
   - páginas de drill through e de dica;
   - a Paleta Cockpit em todos os visuais;
   - "melhor quando" por medida (horas extras, ausências e desligamentos com "menor é melhor").
