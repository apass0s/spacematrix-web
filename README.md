# Spacematrix Web

[English version](README.en.md) · **Aplicativo:** https://apass0s.github.io/spacematrix-web/

Análise da densidade de tecidos urbanos no navegador, segundo o método **Spacematrix** (Berghauser Pont & Haupt): **FSI**, **GSI** e **densidade de rede N**, com os indicadores derivados **L**, **OSR** e **tara**, nos níveis de **lote**, **ilha** e **tecido**. A partir de quatro arquivos DXF, o aplicativo corrige automaticamente a geometria e a topologia, calcula os indicadores, mostra mapas 2D e 3D e o diagrama Spacemate, e tem uma ferramenta de projeto que gera novas edificações para uma ilha.

**Privacidade:** tudo é processado no seu navegador. Os arquivos não são enviados para nenhum servidor.

> Esta ferramenta é um trabalho independente, sem afiliação com os autores ou a editora do livro.

## Como usar

**Sem arquivos à mão?** Na tela inicial, **Testar com dados de exemplo** abre uma amostra inspirada no Benfica (Fortaleza), no entorno do instituto de arquitetura da UFC, com alturas e alguns erros de desenho propositais. As vias seguem o OpenStreetMap (© colaboradores do OpenStreetMap, [ODbL](https://www.openstreetmap.org/copyright)); lotes, edificações e alturas são inventados. Os arquivos também podem ser baixados; são gerados por `node scripts/make-demo.mjs`.

1. **Carregue os quatro DXF** (arraste os quatro de uma vez ou escolha cada um): edificações, lotes, vias externas e vias internas. Os arquivos são reconhecidos pelo nome (`edif…`, `lote…`, `extern…`, `intern…`/`vias…`); se não forem, escolha a função de cada um. Ajuste a unidade se o cabeçalho do DXF estiver errado.
2. **Relatório de correções:** confira o que foi corrigido (lista, camada "Problemas" no mapa, JSON/CSV). Se precisar, mude as tolerâncias e reexecute. Clique em **Aceitar e analisar**.
3. **Alturas:** selecione edificações (clique, Shift/Ctrl+clique, retângulo, laço, "todas do lote/ilha", "sem altura") e informe a **altura (m)** ou o **nº de pavimentos**. Desfazer/refazer com Ctrl+Z / Ctrl+Y. Também é possível importar/exportar um CSV `id, cx, cy, altura, pavimentos`. Se as alturas estão numa coluna de um SIG (QGIS), exporte a camada de edificações como **GeoJSON** (ou CSV com Geometria: AS_WKT), no mesmo SRC dos DXF, e importe esse arquivo: cada edificação recebe o valor do polígono em que está, qualquer que seja a ordem das linhas, e você escolhe a coluna e se ela traz metros ou pavimentos.
4. **Mapas e Spacemate:** escolha o indicador (FSI | GSI), a agregação (lote | ilha) e a vista (2D, 3D, 2D + 3D, Spacemate). Selecionar um lote destaca lote → ilha → tecido no Spacemate. O agrupamento k-means (exploratório) pode colorir o Spacemate e os mapas.
5. **Proposta:** no cenário "Proposta", escolha uma ilha, defina as configurações gerais da ilha (GSI_max, FSI_max, L_max, recuo frontal mínimo e fatiamento em blocos) e, se um lote precisar ser diferente dos demais, configurações específicas para ele (GSI, FSI e L efetivos, recuo e fatiamento). Lotes vizinhos podem ser **remembrados** num lote maior, que recebe uma edificação; escolha os lotes no painel ou diretamente no mapa 2D/3D (clique, Retângulo ou Laço). Para alterar só alguns lotes, escolha "Lotes sem configurações específicas: ficam como existem": a proposta muda apenas os lotes com configurações específicas (e os remembrados), e os demais mantêm as edificações existentes. Gere uma ou mais propostas. Compare com o existente e exporte em DXF ou GeoJSON.
6. **Projeto:** salve no navegador ou baixe um arquivo `.json` (geometria lida, parâmetros, alturas, propostas).

Os botões **ⓘ** explicam cada indicador e recurso, com as páginas do livro.

## Convenções dos arquivos DXF

| Arquivo       | Conteúdo esperado                                                                                                                                                                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Edificações   | Projeções como `HATCH` (contornos de polilinha ou de arestas: linhas, arcos, elipses, splines) ou polilinhas fechadas. Pátios: contorno interno de um `HATCH`, ou polilinha fechada dentro de outra edificação **sem altura ou com altura 0** (com altura acima de 0, é uma edificação). |
| Lotes         | Idem.                                                                                                                                                                                                                                                                                    |
| Vias externas | O **contorno do tecido** no **eixo** das vias que o delimitam: uma polilinha fechada (aceita-se "não fechada" com o primeiro vértice igual ao último), ou pedaços ligados ponta a ponta; lacunas até 10 m são ligadas e listadas como avisos.                                            |
| Vias internas | **Eixos** das vias internas: `LINE`, `LWPOLYLINE`, `POLYLINE`, `ARC`, `SPLINE`.                                                                                                                                                                                                          |

- DXF ASCII (não binário). Blocos (`INSERT`) são expandidos; se houver mais de uma camada, aparece um filtro de camadas.
- **Unidades:** se `$INSUNITS` estiver ausente, ou se as coordenadas parecerem UTM em metros mas o cabeçalho disser outra coisa, a ferramenta usa metros e avisa. Há um seletor de unidade por arquivo (m, cm, mm, ft, in).
- As coordenadas são deslocadas para uma **origem local** (o canto do retângulo envolvente, em metros inteiros), que é somada de volta nas exportações.
- Arcos e bulges viram vértices a cada 5°.

## Parâmetros da limpeza

| Parâmetro                      | Padrão   | Efeito                                                                                                           |
| ------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------------- |
| Tolerância de ajuste (snap)    | 0,5 m    | Pontas a até essa distância da rede são conectadas (fecha lacunas).                                              |
| Ponta solta máxima a remover   | 1,0 m    | Ramos sem saída mais curtos são erros e são removidos; os mais longos são ruas sem saída reais e contam em Σl_i. |
| Área mínima                    | 1 m²     | Polígonos, partes e faces menores são espúrios.                                                                  |
| Limite de sliver               | 0,2 m    | Área/perímetro abaixo disso (≈ metade da largura): removido.                                                     |
| Tolerância de pertinência      | 5 %      | Parte da área que pode ficar fora do contêiner.                                                                  |
| Distância ao lote mais próximo | 2 m      | Edificação fora de todos os lotes vai para o lote mais próximo dentro dessa distância; senão, conta só na ilha.  |
| Simplificação                  | 0,01 m   | Douglas–Peucker para vértices duplicados e colineares.                                                           |
| IoU de duplicata               | 0,95     | Polígonos com interseção/união acima disso são duplicatas.                                                       |
| Sobreposição de lotes          | divisa   | O trecho sobreposto fica com o lote que tem mais divisa com ele (ou com o maior).                                |
| Sobreposição de edificações    | recortar | Recortar a menor ou unir as duas.                                                                                |
| Lote em várias ilhas           | inteiro  | Atribuir inteiro à ilha majoritária (e sinalizar) ou dividir ao longo da rede.                                   |

A limpeza é **determinística**: mesma entrada e parâmetros dão os mesmos identificadores (I01…, L001…, B0001…, em ordem norte→sul, oeste→leste) e resultados.

## Fórmulas

Para cada agregação _x_ (lote, ilha, tecido):

- **GSI** = B / A (B = Σ projeções)
- **FSI** = F / A (F = Σ projeção × pavimentos)
- **L** = FSI / GSI (indefinido se GSI = 0)
- **OSR** = (1 − GSI) / FSI (indefinido se FSI = 0)
- **Tara da ilha** T = 1 − Σ A_lotes / A_ilha
- **N_f** = (Σl_i + Σl_e / 2) / A_f (só tecido), em m/m² e m/ha (× 10 000)

Pavimentos a partir da altura: ⌊altura / pé-direito⌋ (padrão 3 m); abaixo de um pavimento conta 0 (opção "contar como 1").

## Limitações

- F = projeção × pavimentos (sem recuos entre pavimentos, mezaninos ou subsolos; o livro usa a NEN 2580).
- A rede é tratada como **eixos**: as ilhas incluem meia largura de rua e Σ A_ilhas = A_tecido. No livro a ilha termina no alinhamento; por isso os GSI/FSI de ilha daqui são menores, e a tara do tecido não é mostrada (seria sempre 0).
- Edificações sem lote contam para a ilha e o tecido, não para nenhum lote. Edificações sobre vários lotes contam inteiras no lote com a maior parte delas.
- O agrupamento k-means é **exploratório** e não corresponde aos "tipos de tecido urbano" do livro.
- Ferramenta de projeto: uma edificação por lote, sem afastamentos laterais/fundos, gabarito ou legislação.
- DXF binário não é suportado; extrusões fora do eixo Z são projetadas no plano.

## Rodar localmente

Requer Node.js 20 ou mais recente.

```bash
npm i
npm run dev          # http://localhost:5173
npm test             # testes unitários (Vitest)
npm run e2e          # testes de ponta a ponta (Playwright; use ./dados para os testes com dados reais)
npm run e2e:live     # verifica o site publicado (precisa de ./dados)
npm run lint
npm run build        # gera dist/
```

Para os testes com dados reais e o botão "Carregar dados de desenvolvimento" (só em `npm run dev`), coloque os quatro DXF em `./dados/`. Essa pasta não vai para o repositório.

## Publicar (GitHub Pages)

O workflow `.github/workflows/deploy.yml` roda lint, testes e build a cada push na branch `main` e publica `dist/` no GitHub Pages. No repositório: **Settings → Pages → Source: GitHub Actions**. O caminho base vem do nome do repositório (`BASE_PATH=/<repo>/`).

## Referência

BERGHAUSER PONT, Meta; HAUPT, Per. **Spacematrix: space, density and urban form**. Ed. rev. e ampl. Rotterdam: nai010 publishers, 2023. ISBN 978-94-6208-539-8.

O método foi publicado originalmente na 1ª edição (Rotterdam: NAi Publishers, 2010). O livro não faz parte deste repositório.

## Autoria

Aderson Passos — LInA-UFC (Laboratório de Modelagem da Informação da Universidade Federal do Ceará).

## Licença

Código sob a licença [MIT](LICENSE). Os dados DXF e o livro não fazem parte do repositório. Decisões de projeto: [DECISOES.md](DECISOES.md).
