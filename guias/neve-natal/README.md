# Neve de Natal no HTML Content

Neve caindo, com fundo transparente, para decorar um relatório no fim do ano. É uma medida DAX que gera HTML e CSS para o visual **HTML Content** (de Daniel Marsh-Patrick, na loja do Power BI). Não usa imagem nem JavaScript, e a neve preenche o visual em qualquer tamanho: uma faixa fina no topo, um quadro estreito ao lado ou a página inteira.

<p align="center"><img src="neve.png" width="760" alt="Neve branca sobre um relatório de fundo escuro e neve azul-gelo sobre um relatório de fundo claro"></p>

A [prévia](previa.html) mostra a neve animada em quadros de tamanhos diferentes (abra o arquivo no navegador).

## Como usar

1. **Visual:** em **Visualizações → `…` → Obter mais visuais**, procure **HTML Content** e adicione.
2. **Medida:** crie uma medida nova e cole o conteúdo de [`Neve.dax`](Neve.dax) (o nome da medida é `Neve`).
3. **Campo:** coloque o HTML Content na página e arraste a medida `Neve` para o campo **Values**.
4. **Fundo transparente:** no painel **Formatar visual → Geral**, desligue **Efeitos → Tela de fundo**, a **Borda** e o **Título**. Desligue também os **Ícones de cabeçalho** (ou **Cabeçalho do visual**), para não aparecer o menu `…` ao passar o mouse.
5. **Tamanho e posição:** arraste e redimensione como quiser. A neve sempre ocupa o visual inteiro.

### Na frente ou atrás dos outros visuais

O Power BI entrega o clique ao visual que está por cima. Com a neve **na frente** de um gráfico ou de uma segmentação, esse visual deixa de receber cliques e dicas de ferramenta na área coberta.

- **Atrás dos visuais (recomendado para cobrir a página toda):** selecione o HTML Content e use **Formatar → Organizar → Enviar para trás**. A neve aparece no fundo da página e atrás dos visuais com fundo transparente ou semitransparente, e todos continuam clicáveis.
- **Na frente:** só sobre áreas sem interação, como o título da página, um banner ou as margens.

## Ajustes

As três primeiras linhas da medida são as únicas que você precisa mudar:

| Variável | O que faz | Valores |
|---|---|---|
| `CorNeve` | Cor dos flocos | `"#FFFFFF"` em fundo escuro (padrão). Em fundo claro, use `"#A9C9E0"` (azul-gelo), porque a neve branca some no branco. Aceita qualquer cor CSS. |
| `Velocidade` | Velocidade da queda | `1` é o padrão, `0.5` cai na metade da velocidade e `2` no dobro. |
| `Intensidade` | Quantidade de neve | `1` leve, `2` média (padrão) e `3` forte. |

## Como funciona

A neve tem sete camadas em três profundidades. As de trás têm flocos pequenos, mais claros e lentos. As da frente têm flocos maiores, que caem mais rápido e balançam de um lado para o outro. Cada camada é um padrão de flocos que se repete pela área toda, por isso a densidade é a mesma em qualquer tamanho. A animação só desloca as camadas (`transform`), o que pesa pouco no relatório. A medida troca os marcadores `$NEVE`, `$T1`…`$T7` (duração de cada camada), `$Q2` e `$Q3` (camadas extras da intensidade) no modelo de HTML.

## Se não aparecer

- **Nada aparece:** confira se a medida está em **Values** e se a cor da neve contrasta com o fundo (neve branca em fundo branco fica invisível).
- **Erro ao salvar a medida:** se o seu Power BI usa `;` para separar argumentos nas fórmulas (**Opções → Configurações regionais → separadores DAX locais**), troque as vírgulas entre os argumentos das funções por `;` e o `0.5` por `0,5`. Não mexa nas vírgulas dentro do texto entre aspas.
- **Aparece o código em vez da neve:** no formato do HTML Content, deixe a opção de mostrar o HTML bruto (raw HTML) desligada.
