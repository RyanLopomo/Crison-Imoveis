# Integração entre painel e site — 27/11/2026

## Diagnóstico anterior às alterações

Reprodução por formulário real, upload local, APIs e SQL em PostgreSQL temporário isolado. Evidência sem credenciais: `.local/evidence/catalogue-before.json`.

- A: cadastro retornou 201, gerou ID, persistiu no SQL e apareceu na API administrativa, API pública e `/imoveis`, mas não na home, mesmo disponível e destacado. O caso de um único cadastro ausente em `/imoveis` não se reproduziu localmente. Foram comprovadas outras causas de desaparecimento: filtros por disponibilidade e cortes sem paginação. Com 207 registros, administração retornava 200 e API pública 100. A API pública anunciava cache CDN de 60 segundos com stale-while-revalidate de 300; atraso real na CDN remota não foi testado. A tela de criação permanecia no formulário após salvar.
- B: os três cards fixos da home apareciam com zero registros correspondentes no banco: Casa Alto Padrão em Jundiaí, Apartamento Médio Padrão, Terreno para Investimento. Sua legitimidade não foi confirmada; não foram importados.
- C: home importava `featuredProperties` de src/data, catálogo consultava src/lib/api e APIs repetiam filtros próprios. Filtros visuais existentes nem estavam conectados ao catálogo. Não havia publicação independente de disponibilidade. O seed continha cópias demonstrativas com detalhes adicionais que não comprovam legitimidade.

No ambiente local, DATABASE_URL é compartilhada pelo cliente Prisma usado por todas as rotas; DIRECT_URL aponta ao mesmo banco. Valores não foram registrados. Nenhum ambiente remoto autenticado está disponível para comparar bancos ou deployment; não afirmar divergência remota sem evidência.

O anexo recebido termina em “Reserv” na seção 10. Foram considerados os estados/filtros descritos nas seções completas, preservando as funcionalidades anteriores. Requisitos adicionais podem ser incorporados quando enviados.

## Implementação

- PostgreSQL passa a ser a única fonte comercial. Home, catálogo, APIs, filtros e contadores usam `src/lib/properties.ts`; estados/visibilidade/ordenação ficam em `property-rules.ts`. O cliente Prisma compartilhado continua lendo DATABASE_URL no servidor.
- A home mantém fundo, dourado, títulos, fotos, animações e três cards. Consulta apenas Publicado + Disponível + featured, ordenando updatedAt desc e id asc. Link Ver todos os destaques abre o catálogo filtrado; estado vazio não usa demonstrações. Links de interesse levam título e ID reais.
- A migration aditiva `20261127010000_property_publication` acrescenta publicationStatus. Preserva como Publicado os disponíveis existentes, pois já eram públicos no catálogo anterior; demais ficam Despublicado. Futuras inserções recebem Rascunho por padrão. Nenhum dado antigo de título, imagem, disponibilidade ou destaque é apagado.
- Publicação e disponibilidade são independentes. Publicação: Rascunho/Publicado/Despublicado. Disponibilidade: Disponível/Reservado/Vendido/Alugado. Reservados, vendidos, alugados, rascunhos e despublicados ficam fora de todas as consultas públicas, inclusive por ID e facetas. Publicar um indisponível é rejeitado; mudar a disponibilidade de um publicado o oculta sem apagar sua preferência de destaque.
- Formulário: Salvar rascunho, Publicar imóvel, Atualizar imóvel, Despublicar imóvel e checkbox Imóvel em destaque com a descrição solicitada. Rascunhos mantêm as validações de cadastro e fotografia obrigatória existentes. Após 201 com ID, a criação redireciona à listagem; confirmação visual exige encontrar esse ID no GET real. Falhas preservam formulário e galeria.
- PATCH valida o objeto completo mesclado, mas grava apenas campos enviados, preservando publicação, destaque e fotos omitidos. Imagem principal e galeria mantêm referências consistentes.
- Listagem administrativa: capa, nome, preço, localização, publicação, disponibilidade, destaque, última atualização e ações. Filtros Todos/Publicados/Rascunhos/Reservados/Vendidos/Despublicados/Alugados. “Publicados” representa a publicação, não garante disponibilidade; a interface explica e indica Visível no site/Fora do site.
- Paginação real substitui cortes de 100/200: padrão público 12 e administrativo 20, máximo 100 por página. APIs preservam arrays e incluem X-Total-Count, X-Page, X-Page-Size, X-Total-Pages. Páginas exibem navegação e total. Leituras de itens/total usam transação RepeatableRead para coerência da página.
- Filtros públicos de tipo, cidade, categoria, preço e destaque consultam a mesma base; as opções vêm somente de imóveis públicos. Nenhuma cidade privada de rascunho é exposta nas opções.
- Removido cache compartilhado/stale da API pública. Páginas são dinâmicas; mutations chamam revalidatePath e a administração atualiza a listagem/router após confirmação. Isso atualiza novas consultas/navegações; não há push remoto em tempo real para navegadores já abertos.
- Removidos `featuredProperties` comerciais de src/data e o seed demonstrativo. Conteúdo institucional permanece. O importador é manual, protegido por autorização e idempotente; nenhuma importação real foi executada.
- Login, sessões, autorização, Origin, rate limits, upload, clipboard, otimização e galeria anteriores foram preservados e submetidos às suítes existentes.

## Arquivos principais

Novos: `src/lib/properties.ts`, `property-rules.ts`, `property-contact.ts`, `property-revalidation.ts`; `src/app/imoveis/error.tsx`; migration de publicação; `scripts/import-properties.ts`; `tests/catalogue/run.mjs`; este relatório.

Atualizados: schema Prisma, validação de imóveis, APIs públicas/administrativas, home/destaques, catálogo/filtros, PropertyCard, header, formulário/listagem administrativa, dashboard, testes de segurança/mídia, scripts package.json, PROJECT_CONTEXT.md, README.md e referência no UPDATE_REPORT.md. Removidos: consulta duplicada src/lib/api.ts e prisma/seed.ts demonstrativo. Não foram alteradas credenciais, fornecedores, dependências ou configurações remotas.

## Validação

| Check executado | Resultado |
| --- | --- |
| Build de produção Next 16.4.6 | Aprovado, sem avisos. |
| TypeScript e lint | Aprovados, saída 0. |
| test:security | 105 verificações aprovadas. |
| test:media | 85 verificações aprovadas, incluindo timeout real e persistência da galeria. |
| test:catalogue | 62 verificações aprovadas; zero falhas finais e zero erros JS não tratados. |
| npm audit | Zero vulnerabilidades conhecidas. |
| Segredos no frontend | 21 arquivos estáticos examinados; nenhum valor privado configurado encontrado. |

Total: **252 verificações aprovadas**, com PostgreSQL, mídia e contas temporários isolados. Casos de falha da API são interceptações controladas somente no navegador de teste. Nenhuma base real recebeu os registros de testes ou do importador.

Integração testada: migration preservando legados; cadastro e SQL real; rascunho privado; publicar/despublicar; reservado/vendido/alugado ocultos; destaque e sua remoção; três cards e ordem determinística; demais destaques no catálogo; alterações parciais sem perda de campos; filtros e contadores conferidos por SQL; paginação alcançando mais de 200 registros administrativos e mais de 100 públicos; proibição de bypass por parâmetros, mass assignment, ausência de sessão e Origin externo; falhas sem sucesso fictício; responsividade; links com ID real; importação dry run, autorização e idempotência; persistência após reinício.

Evidências: `.local/evidence/catalogue-before.json`, `catalogue-results.json`, `catalogue-server.log`, `integration-secrets-scan.json`, `integration-final-checks.json`, `.local/audit-integration.json`. Screenshots reais de home, catálogo e administração desktop/celular ficam em `.local/evidence/integration-*.png`; fotos uniformes são fixtures de teste. Capturas foram revisadas visualmente, com imagens carregadas e animações de entrada preservadas. Home e catálogo locais também responderam HTTP 200 após a entrega.

Durante os checks, a importação default do pacote CommonJS @next/env falhou no runtime tsx, embora passasse no typecheck. Corrigida para a exportação nomeada loadEnvConfig; dry run e importação isolada foram executados com sucesso. Nenhuma dependência foi adicionada para contornar o problema.

## Procedimento de importação somente para imóveis legítimos

Os três anúncios antigos não são automaticamente considerados reais. Antes de qualquer gravação, o responsável precisa confirmar a existência/legitimidade de cada imóvel, os dados comerciais completos e os direitos das fotografias. Se faltar descrição ou outro campo obrigatório, solicitar os dados; não reaproveitar textos demonstrativos como informação real.

1. Preparar JSON privado com array de objetos `{id, data}`. IDs estáveis devem corresponder a `import-` seguido por 1–50 caracteres alfanuméricos, hífen ou underscore. Reutilizar os mesmos IDs nas execuções futuras.
2. Em data, informar valores reais de title, description, price inteiro, type, category, city, neighborhood e imageUrl; imageUrls é a galeria, com a capa primeiro. Usar fotos aprovadas previamente enviadas ao armazenamento configurado. Não usar URLs externas arbitrárias. Campos opcionais ausentes continuam ausentes; não inventar endereço, área ou descrição.
3. publicationStatus deve ser Rascunho (ou omitido para usar o padrão). Preencher status e featured conforme a revisão; publicar apenas depois, pelo painel.
4. Validar sem gravar: `npm.cmd run properties:import -- --file .local/imoveis-aprovados.json`.
5. Somente após autorização real do responsável, executar manualmente no banco correto: `npm.cmd run properties:import -- --file .local/imoveis-aprovados.json --apply --approved`.
6. O importador usa createMany com skipDuplicates por ID. Repetir não cria cópias nem sobrescreve edições/publicação de registros existentes. Revisar no painel e publicar explicitamente os aprovados. `db:seed` é apenas alias deste procedimento e não contém anúncios prontos.

O flag --approved registra a intenção do operador; não substitui a autorização do responsável. O agente não executou esses comandos contra o banco real ou produção.

## Deploy e rollback

Nenhuma publicação remota foi realizada. Antes de implantar:

1. Confirmar banco alvo, ambiente Preview/Production e armazenamento; preservar backup do banco/mídia. Valores de conexão nunca devem entrar em relatórios/logs. Comparar o destino real de DATABASE_URL/DIRECT_URL considerando conexões pooled e diretas do Neon; hosts diferentes podem representar a mesma base.
2. Instalar pelo lockfile e rodar geração Prisma, lint, typecheck, build e as três suítes. Não executar seed/importação comercial automaticamente no pipeline.
3. Aplicar `npm.cmd run db:migrate` ao destino autorizado, antes de iniciar a nova aplicação. Usar janela controlada/rollout coordenado para que código antigo não continue ignorando publicationStatus durante a transição.
4. Implantar e verificar com imóvel legítimo autorizado: rascunho não público, publicar, catálogo, destaque/home, reservar e despublicar. Conferir headers/CDN e se todas as rotas apontam ao mesmo ambiente esperado. Validar também Blob/Resend em staging.

Rollback: preservar a coluna publicationStatus, a galeria, dados e mídia. Reverter somente a mudança problemática de UI/código, mantendo as regras Publicado + Disponível em **todas** as consultas públicas e as correções de segurança anteriores. Voltar cegamente ao código antigo que filtra só status poderia expor rascunhos; não fazê-lo. Não executar DROP COLUMN, migrate reset, apagar fotos ou reimportar o seed antigo. Backup de fontes anteriores em `.local/backup-before-catalogue-update`, sem .env; revisar seletivamente antes de usar.

## Limites e pendências

- Sem acesso autenticado à Vercel/Neon remotos, não foi possível confirmar divergência entre bases nem executar a validação publicada. Configuração/deploy remoto continua condicionado a autorização e acesso.
- Navegador testado: Edge/Chromium no Windows. Safari/iPhone físico e Firefox não foram executados nesta entrega.
- Permanecem as limitações anteriores de HEIC/HEIF/BMP e limpeza de objetos de mídia órfãos, documentadas em UPDATE_REPORT.md.
- Não há Git neste diretório; branch, remotes e histórico não são verificáveis. Nenhum commit foi criado.
- Leituras sem cache priorizam consistência. Monitorar volume real antes de introduzir cache com invalidação por tags ou busca avançada. Não há sincronização push global entre clientes já abertos.
- O arquivo solicitado termina no início do filtro Reservados; requisitos adicionais além desse trecho não foram recebidos.
