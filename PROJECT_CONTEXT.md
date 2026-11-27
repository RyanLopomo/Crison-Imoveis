# Contexto do projeto CrisOn

Atualizado em 27/11/2026. Reconhecimento inicial feito antes das alterações; este documento descreve o resultado atual. Não contém valores de credenciais.

## Objetivo e identidade

Site imobiliário para Jundiaí e região, com apresentação institucional, catálogo público e painel de imóveis. Preservar fundo quase preto, dourado, títulos serifados, Tailwind e animações Framer Motion. Contato por links de WhatsApp; sem checkout.

## Stack e arquitetura

Node.js 24.16.0; Next.js 16.4.6 com App Router/Turbopack; React/React DOM 19.2.4; TypeScript 5.9.3; Tailwind 4.2.4; Prisma 7.10.0 com PostgreSQL, pg e PrismaPg; Sharp 0.35.5; Vercel Blob 2.8.0; Zod 4.6.7; bcryptjs; jose; Resend; lucide-react; Framer Motion. Testes Node e Playwright 1.64.0. Versões exatas no package-lock.json.

Frontend combina páginas servidor e componentes cliente animados. Backend são Route Handlers Node do próprio Next; sem API separada ou fila de processamento. CSP usa nonce por requisição, portanto renderização dinâmica é intencional.

## Estrutura

- `src/app`: páginas, layout, CSS e APIs. `/` institucional; `/imoveis` catálogo do banco; `/admin/*` login, conta e painel.
- `src/components`: interface pública; `admin` reúne shell responsivo, login, conta, imóveis e galeria de upload.
- `src/lib`: Prisma server-only, autenticação, segurança, validação, política/armazenamento de imagens e consultas centralizadas de imóveis em properties.ts. property-rules.ts define visibilidade, estados e ordenação; property-revalidation.ts invalida páginas após mutations.
- `src/data`: somente conteúdo institucional e categorias descritivas; sem anúncios comerciais hardcoded.
- `src/proxy.ts`: CSP e barreira antecipada de autorização; handlers também validam acesso.
- `prisma`: schema e cinco migrations SQL. O seed demonstrativo foi retirado; importação exige arquivo legítimo revisado e autorização explícita.
- `public`: arquivos estáticos. `tests/security` e `tests/media`: regressões isoladas.
- `.local`: banco, imagens, backup e evidências locais ignorados; `.env`: configuração privada ignorada.
- `next.config.ts`, `prisma.config.ts`, `eslint.config.mjs`, `tsconfig.json`: configuração.

## Banco de dados

PostgreSQL compatível com Neon. O ambiente atual usa embedded-postgres persistente local; nenhum banco de produção foi acessado.

| Tabela | Dados principais |
| --- | --- |
| Property | id, título, descrição, preço inteiro, tipo, categoria, cidade, bairro, endereço/quartos/banheiros/vagas/área opcionais, imageUrl, imageUrls, status de disponibilidade, publicationStatus independente, destaque e datas. Índices por criação, destaque/status e publicação/status/destaque/atualização. |
| Lead | nome, telefone, interesse, mensagem/propertyId opcionais e data; ainda sem formulário público conectado. |
| Admin | nome, e-mail único, hash bcrypt, verificação de e-mail, telefone de recuperação opcional, versão de sessão e datas. |
| AdminSession | hash do identificador de sessão, FK Admin, expiração e criação. |
| AccountToken | hash de token, finalidade, novo e-mail opcional, expiração e consumo; FK Admin. |
| AuthRateLimit | chave do bucket temporal, contador e expiração. |

A migration aditiva `20261127000000_property_gallery` acrescenta imageUrls e copia a capa existente para a galeria. imageUrl continua sendo a primeira foto; a ordem do array define a ordem da galeria. Nenhuma imagem antiga é reencodificada. Não executar reset do banco real.

A migration aditiva `20261127010000_property_publication` mantém os disponíveis existentes como Publicado, preservando a visibilidade anterior; demais registros existentes entram Despublicado. Novos registros têm padrão Rascunho. Disponibilidade: Disponível/Reservado/Vendido/Alugado. Publicação: Rascunho/Publicado/Despublicado. Apenas Publicado + Disponível pode sair nas consultas públicas; destaque também precisa de featured=true.

## Autenticação e autorização

Bootstrap da primeira conta por ADMIN_EMAIL/ADMIN_PASSWORD_HASH sob lock transacional; não sobrescreve contas existentes. Bcrypt custo 12, JWT HS256, duração máxima de oito horas, sessão aleatória persistida como SHA-256 e checada no banco. Cookie HttpOnly/SameSite Strict, Secure em produção.

Logout revoga a sessão; alteração de senha e confirmação de e-mail revogam sessões anteriores. Recuperação usa token aleatório, hash persistido, validade de vinte minutos e consumo único. Resend envia e-mails via `after` do Next. Todos os Admin têm permissão global: sem tenants, RBAC ou cadastro público de administradores.

Proxy e backend validam autorização; mutations também conferem Origin, limites e payload. Upload permite 120 tentativas por administrador a cada quinze minutos; mutations de imóveis mantêm limite de 30. Não expor hashes, tokens ou segredos nas APIs.

## APIs e funcionalidades

- GET `/api/properties` e `/api/properties/[id]`: apenas publicados e disponíveis; POST/PATCH/DELETE: administração autenticada. PATCH parcial preserva campos omitidos e valida a combinação completa.
- GET `/api/admin/properties`: lista administrativa; `/api/admin/login`, `/logout` e `/account/[action]`: conta e sessões.
- POST `/api/admin/upload`: uma foto validada por requisição; GET `/api/media/[name]`: leitura pública restrita dos arquivos locais.
- Dashboard, CRUD, conta, recuperação, navegação responsiva e catálogo implementados. Paginação pública padrão 12 e administrativa 20; pageSize máximo 100. APIs mantêm arrays e expõem X-Total-Count, X-Page, X-Page-Size e X-Total-Pages. Nenhum corte invisível em 100/200 registros.
- Home consulta até três destaques reais publicados/disponíveis, por updatedAt desc e id asc. Mantém o layout anterior e oferece /imoveis?destaque=1 para os demais. Sem fallback demonstrativo. Links de interesse levam título e ID reais ao WhatsApp.
- Catálogo, APIs, dashboard, filtros e contadores usam a mesma camada Prisma/PostgreSQL. Facetas públicas derivam só de registros visíveis. API pública usa no-store; páginas dinâmicas e revalidatePath após mutations evitam resultados antigos em novas consultas. Não há push automático para todos os navegadores já abertos.
- Formulário oferece Salvar rascunho/Publicar imóvel/Atualizar imóvel/Despublicar imóvel e destaque. Cadastro confirmado redireciona à listagem; sucesso de criação só aparece ao encontrar o ID persistido. A listagem mostra capa, preço, localização, publicação, disponibilidade, destaque e atualização, com filtros Todos/Publicados/Rascunhos/Reservados/Vendidos/Despublicados/Alugados. Publicados indisponíveis permanecem fora do site.
- Login possui olho acessível, senha oculta inicialmente e preservação de valor/foco/seleção ao alternar.
- Galeria aceita seleção múltipla, arraste e paste nativo. Não intercepta colagem em campos de texto nem envia HTML/URLs do clipboard.
- Até vinte fotos; prévias antes do envio, dois uploads simultâneos, progresso individual, cancelamento, retry, remoção, ordenação e capa. Fotos concluídas são preservadas quando outra falha. Pendentes precisam ser enviadas/removidas; falhas são explicitamente excluídas do salvamento.
- Duplicidades de bytes são detectadas na seleção atual; URLs repetidas são rejeitadas no backend. Não há deduplicação global de fotos entre sessões ou imóveis.
- Galeria existente é carregada na edição. Catálogo público permite alternar fotos e usa next/image com variantes responsivas e cache.

## Imagens e armazenamento

JPG/JPEG, PNG, WebP e AVIF são efetivamente decodificados e convertidos em WebP. HEIC/HEIF e BMP recebem limitação explícita: o Sharp pré-compilado instalado não oferece seus decoders necessários; suporte futuro exige infraestrutura/dependências apropriadas.

Limites: 4 MiB por arquivo, 40 megapixels, 12.000 pixels por lado e apenas imagens estáticas. Validação inclui extensão, MIME quando disponível, assinatura e decodificação real. Nomes de destino são UUIDs, sem sobrescrita. Servidor corrige orientação EXIF, mantém proporção, limita lado maior a 2.560 pixels, usa WebP qualidade 88 e remove metadados, incluindo GPS. Imagens antigas permanecem intactas.

IMAGE_STORAGE_DRIVER escolhe `local` ou `vercel`; padrão vercel. Local grava em `.local/uploads` ou LOCAL_IMAGE_DIR e exige disco persistente. É bloqueado quando VERCEL está definido; não há fallback silencioso para disco temporário. Leitura local aceita apenas nomes UUID WebP; não recebe caminhos arbitrários. Arquivos runtime não entram no tracing do deployment.

Produção Vercel mantém Blob público para leitura, escrita exclusivamente no backend com BLOB_READ_WRITE_TOKEN. Ausência/configuração incorreta produz erro identificável. Timeout: 60 segundos no cliente, 15 no Sharp e 30 no armazenamento externo. Cancelar pode deixar um objeto órfão se o servidor já concluiu a gravação.

next/image tem qualidade permitida 75, caminhos locais restritos a `/api/media/*`, hosts remotos Blob/Unsplash permitidos e redirects desativados. Gera variantes menores sob demanda, sem duplicar originais no armazenamento.

## Diagnóstico original comprovado

Antes das alterações, JPG, PNG e WebP válidos retornavam HTTP 400 genérico. Neste ambiente faltava BLOB_READ_WRITE_TOKEN e o backend exigia Blob em todos os ambientes. A interface descartava detalhes do erro. A regex também rejeitava um PNG válido com ponto no nome. Evidência: `.local/evidence/upload-before.json`.

Não houve acesso ao deployment remoto; não afirmar que a configuração publicada tem a mesma causa sem verificá-la. A correção local usa armazenamento persistente explícito, sem enfraquecer autenticação ou validação.

Na integração posterior, foi comprovado cadastro 201/SQL/catalogue funcional, mas ausência na home estática e demonstrações sem registros reais. Com 207 registros, APIs cortavam 100/200. Evidência: .local/evidence/catalogue-before.json. Causas, testes e importação autorizada estão em INTEGRATION_REPORT.md. Não foi comprovada divergência entre bancos remotos.

## Ambiente, integrações e infraestrutura

Variáveis: DATABASE_URL; DIRECT_URL para migrations; AUTH_SECRET com pelo menos 32 caracteres; ADMIN_EMAIL e ADMIN_PASSWORD_HASH somente para bootstrap; IMAGE_STORAGE_DRIVER; BLOB_READ_WRITE_TOKEN para Blob; LOCAL_IMAGE_DIR opcional no modo local; RESEND_API_KEY, EMAIL_FROM e NEXT_PUBLIC_APP_URL para recuperação/confirmação. Escape os caracteres `$` de hashes bcrypt nos arquivos .env lidos pelo Next.

Integrações: PostgreSQL/Neon, Vercel Blob, Resend, WhatsApp por links, Unsplash e Google Fonts no build. Nenhum bucket S3 configurado. Aplicação preparada para Vercel, mas domínio, deployment, store e entrega real de e-mail não foram verificados. Não publicar sem autorização.

Fotos locais não são transferidas automaticamente ao Blob ao trocar o driver. Antes de publicar fotos locais, é necessário importá-las e atualizar suas referências em operação autorizada.

## Segurança, testes e Git

Dependências foram atualizadas na mesma linha principal para corrigir alertas: Next/ESLint config 16.4.6, Zod 4.6.7 e transitivas compatíveis. Auditoria npm final desta entrega: zero vulnerabilidades conhecidas. Isso não equivale a garantia de ausência de falhas futuras. SECURITY_AUDIT.md é histórico de 07/10/2026; suas contagens não representam o estado atual.

`test:security` cobre autorização, CSRF/Origin, sessões, XSS, tokens, rate limits e recuperação usando PostgreSQL temporário e transporte de e-mail local. `test:media` cobre imagens reais, UI, clipboard, falhas, persistência e reinício. `test:catalogue` cobre integração real, publicação, destaques, filtros, paginação acima de 200, migração preservando legados e importação idempotente em ambiente isolado. Falhas de rede/servidor são injetadas apenas no navegador de teste. Resultados atuais e screenshots ficam em `.local/evidence`; relatórios em UPDATE_REPORT.md e INTEGRATION_REPORT.md.

Rodada final de integração: 105 + 85 + 62 = 252 verificações aprovadas; lint, typecheck e build sem avisos aprovados; auditoria npm sem vulnerabilidades. Nenhum valor privado foi encontrado nos 21 arquivos estáticos examinados.

Git conectado ao repositorio existente https://github.com/RyanLopomo/Crison-Imoveis, branch main, preservando o historico remoto. Os relatos anteriores de ausencia de Git descrevem o estado antes desta conexao.

## Operação e próximos trabalhos

PowerShell: usar npm.cmd/npx.cmd. Instalar com `npm.cmd ci`; banco local com `node .local/start-db.mjs`; aplicação com `npm.cmd run dev`. Dados do PostgreSQL em `.local/postgres`. Gerar Prisma e aplicar migrations antes de implantar a nova aplicação.

Checks: `npm.cmd run lint`, `npm.cmd run typecheck`, `npm.cmd run build`, `npm.cmd run test:security`, `npm.cmd run test:media`, `npm.cmd run test:catalogue`, `npm.cmd audit`. Produção própria: build e `npm.cmd start`; Vercel: pipeline equivalente com banco/Blob/Resend configurados. Deploy e rollback detalhados nos relatórios. Importação: scripts/import-properties.ts, com validação por padrão e --apply --approved somente mediante autorização; não executada sobre dados reais.

Pendências: staging/deployment remoto e Blob/Resend reais; Safari/iPhone e gerenciadores externos; HEIC/HEIF/BMP; limpeza segura de mídia órfã; página de detalhe público de imóvel; captura de leads; SMS/MFA/RBAC; CI e repositório Git. Não introduzir seed demonstrativo em produção.
