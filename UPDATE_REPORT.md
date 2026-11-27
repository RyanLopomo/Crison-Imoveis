# Relatório de atualização CrisOn — 27/11/2026

Atualização posterior de integração entre painel e site: consulte **INTEGRATION_REPORT.md**. Este documento preserva o diagnóstico e a entrega anteriores de upload/login; PROJECT_CONTEXT.md descreve a arquitetura atual.

## Diagnóstico registrado antes da implementação

Reprodução autenticada local, sem criar imóveis nem alterar credenciais: JPG, PNG e WebP válidos retornaram HTTP 400 com "Não foi possível concluir a operação.". BLOB_READ_WRITE_TOKEN está ausente neste ambiente. O handler só usa Vercel Blob, portanto todo formato válido falha na etapa de armazenamento. A interface descarta a mensagem do servidor. Um PNG com nome foto.sala.png também foi rejeitado pela expressão do nome.

Evidência original: `.local/evidence/upload-before.json`, sem valores de segredos. Inspeção da sequência do handler confirma validação Sharp antes da chamada put do Blob. Não houve acesso ao deployment remoto; o diagnóstico de produção permanece condicionado à sua configuração real.

## Solução implementada

- Login: olho/olho riscado da biblioteca lucide-react; oculto por padrão, botão type=button com ARIA, teclado e restauração do foco e seleção. Campo mantém nome e autocomplete para gerenciadores. Senha não é registrada ou persistida pela funcionalidade.
- Armazenamento: driver explícito local/vercel. Ambiente atual usa disco persistente local, com leitura pública apenas de UUIDs WebP; produção mantém Vercel Blob com escrita autenticada no servidor. Modo local é bloqueado na Vercel e não existe fallback silencioso para filesystem efêmero.
- Upload: mensagens identificáveis, validação binária e decode real, limites, nome aleatório seguro, sem sobrescrita e rate limit. MIME ausente de clipboard é aceito somente quando extensão/assinatura/decoder confirmam a imagem. Nomes comuns com pontos e parênteses funcionam; traversal e extensões executáveis são rejeitados.
- Otimização: auto-orientação EXIF, proporção preservada, lado maior até 2.560 pixels, WebP qualidade 88, remoção de EXIF/GPS/XMP. Fotos antigas não são reprocessadas. next/image gera variantes menores/cache com hosts e caminhos permitidos e sem redirects.
- Interface: selecionar múltiplos arquivos, arrastar e colar pelo paste nativo. Textos/HTML/URLs do clipboard não são enviados; inputs, textareas e campos editáveis mantêm o paste normal. Prévia antes de enviar, dois uploads simultâneos, progresso de transferência, estado de processamento, sucesso/falha, retry e cancelamento por arquivo.
- Galeria: até vinte fotos, remoção, ordem e capa; imageUrls persiste a ordem e imageUrl continua como capa para compatibilidade. Edição preserva referências anteriores, inclusive fontes legadas já cadastradas. Uma falha não apaga fotos concluídas nem os dados do formulário. Fotos com falha são explicitamente excluídas do salvamento; pendentes precisam ser enviadas ou removidas.
- Timeouts: 60 segundos no XHR, 15 no processamento Sharp e 30 no armazenamento remoto. Sessão expirada orienta a entrar em outra aba para preservar o formulário.
- Segurança de dependências: Next/ESLint config 16.3.x/16.4.0 → 16.4.6; Zod → 4.6.7; pins compatíveis de undici 6.29.1, effect 3.22.1, fast-uri 3.1.9 e atualização normal da cadeia de lint. Sem audit fix --force ou downgrade do Prisma. Auditoria passou de 17 alertas (1 crítico, 8 altos, 8 moderados) para zero.

## Formatos e limites

| Entrada | Resultado |
| --- | --- |
| JPG/JPEG, PNG, WebP | Upload e conversão real para WebP testados. |
| AVIF | Decode real via Sharp e conversão WebP testados. |
| HEIC/HEIF | Não suportados pelo decoder pré-compilado disponível; mensagem orienta exportar como JPG/PNG/WebP. Não se limita a trocar extensão. |
| BMP | Decoder não disponível nesta instalação; mensagem explícita de exportação. |
| SVG, GIF/animações, arquivos executáveis ou inválidos | Rejeitados. |

Limite de 4 MiB por arquivo, 40 megapixels, 12.000 pixels por lado e vinte fotos por imóvel, validados no backend. O request limitado a arquivo + 64 KiB de overhead fica abaixo do limite padrão de 4,5 MB das Functions Vercel; a opção beta de 20 MiB não foi habilitada nem necessária.

## Arquivos alterados/criados

- `src/components/admin/AdminLogin.tsx`, `ImageUpload.tsx`, `AdminProperties.tsx`.
- `src/components/PropertyCard.tsx`, `src/app/globals.css`.
- `src/lib/image-policy.ts`, `image-storage.ts`, `property-validation.ts`, `security.ts`.
- `src/app/api/admin/upload/route.ts`, `src/app/api/media/[name]/route.ts`, `src/app/api/properties/route.ts`, `src/app/api/properties/[id]/route.ts`.
- `prisma/schema.prisma`, `prisma/migrations/20261127000000_property_gallery/migration.sql`.
- `next.config.ts`, `eslint.config.mjs`, `.env.example`, `package.json`, `package-lock.json`.
- `tests/security/run.mjs`, `tests/media/run.mjs`, `README.md`, `PROJECT_CONTEXT.md`, `UPDATE_REPORT.md`.
- `.env` local: somente acrescentada a seleção IMAGE_STORAGE_DRIVER=local; credenciais anteriores preservadas. Evidências/backup ficam em `.local`, ignorado pelo Git.

## Infraestrutura e configuração

Somente ambiente local alterado. Migration aditiva da galeria aplicada ao PostgreSQL local; nenhuma migration destrutiva ou alteração remota. Banco e serviço de desenvolvimento permanecem locais. Nenhum store/bucket foi tornado publicamente gravável. Nenhum imóvel real foi excluído ou sobrescrito pelos testes; não foram introduzidos dados demonstrativos no banco de produção.

Variáveis sem valores: DATABASE_URL, DIRECT_URL, AUTH_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD_HASH; IMAGE_STORAGE_DRIVER e LOCAL_IMAGE_DIR opcional; BLOB_READ_WRITE_TOKEN para Blob; RESEND_API_KEY, EMAIL_FROM, NEXT_PUBLIC_APP_URL para e-mail/links. `.env.example` documenta os drivers. Não enviar chaves ao frontend.

Produção Vercel: conectar um Blob store **público para leitura**, associar a chave privada do store ao projeto/ambiente correto, configurar IMAGE_STORAGE_DRIVER=vercel e redeployar. Validar acesso e upload com conta administrativa própria em staging. Esta conta/sessão não possui acesso autenticado ao projeto Vercel/Neon/Resend para realizar essas mudanças remotas.

## Validação executada

| Verificação final executada | Resultado |
| --- | --- |
| npm run lint | Aprovado, saída 0. |
| npm run typecheck | Aprovado, saída 0. |
| npm run build | Aprovado com Next 16.4.6, sem avisos; Prisma gerado e páginas/APIs compiladas. |
| npm run test:security | 105 verificações aprovadas, saída 0. |
| npm run test:media | 85 verificações aprovadas, saída 0; falhas finais: zero; erros JavaScript não tratados: zero. |
| npm audit | Zero vulnerabilidades, saída 0. |
| Valores privados no frontend | 19 arquivos estáticos examinados; nenhum valor privado configurado encontrado. |
| Serviço local | Homepage HTTP 200; desenvolvimento continua em localhost:3000. |

Total: **190 verificações de regressão aprovadas**. Reprovadas ao final: **nenhuma**. Não executados: upload/entrega reais em Vercel Blob/Resend, deployment público, Safari/iPhone físico, Firefox e gerenciadores externos de senha. Não declarar estes cenários como aprovados.

Mídia/UI: JPG, JPEG, PNG, WebP, AVIF e MIME ausente; pequeno/grande; EXIF/redimensionamento; duplicados, arquivos vazios/corrompidos/extensão falsa, limites e traversal; múltiplos arquivos; preview; paste real de captura de tela, múltiplos arquivos por ClipboardEvent e paste de texto; arraste por DataTransfer; falhas de rede/servidor injetadas; latência simulada, cancelamento, timeout real de 60 segundos e retry; sessão expirada com formulário preservado; criação/edição/adição/remoção/capa/ordem; exibição pública/otimização; nova sessão e reinício da aplicação. Login: oculto/visível, alternância repetida, foco/cursor, teclado, atributos de autofill, credenciais incorretas e viewports desktop/tablet/celular.

Os testes usam PostgreSQL e arquivos reais exclusivamente temporários, separados do banco do usuário. A API de mídia é real; interceptações no navegador se limitam a criar falhas controladas de rede/servidor/latência. Nenhuma chamada de teste foi enviada à infraestrutura externa. Clipboard de múltiplos arquivos e arraste usam eventos DOM construídos; a colagem de screenshot usa clipboard e atalho nativos do navegador. Nenhum gerenciador externo de senha foi exercitado.

Evidências: `.local/evidence/upload-before.json`, `media-results.json`, `media-server.log`, `secrets-scan.json`, `.local/audit-final.json`. Screenshots reais do Edge headless: login em desktop/tablet/celular e galeria em desktop/celular; inspecionadas visualmente. Cores uniformes nas prévias são arquivos sintéticos de teste, não imóveis reais.

## Problemas encontrados e resolvidos durante a execução

1. Falha original: Blob não configurado e erros ocultados; corrigidos por seleção explícita de armazenamento e erros seguros identificáveis.
2. Validação de nome rejeitava arquivos comuns; corrigida sem usar nomes fornecidos como caminhos de destino.
3. Primeiro build apontou tracing de todo o projeto por acesso dinâmico ao disco. Acesso runtime foi excluído do tracing com instrução suportada pelo Turbopack; o build final não inclui esse aviso nem empacota o volume de fotos.
4. Teste de login inicialmente selecionou o role=alert do anunciador de navegação do Next, lendo texto vazio. Escopo corrigido para o formulário, confirmando a mensagem real de credenciais inválidas.
5. O hook beforeExit de embedded-postgres substituía o código de saída do novo harness. Saída final explícita após limpeza garante exit 1 quando houver falha; a repetição diagnóstica com falha confirmou esse comportamento corrigido.
6. Auditoria histórica estava desatualizada. A auditoria atual foi executada e as dependências corrigidas sem downgrade incompatível.

## Limites, riscos e pendências

- Nenhum deploy foi executado. Upload e exibição no site publicado, permissões reais do Blob e entrega real do Resend dependem de validação em staging com acesso autorizado.
- Testes de navegador usaram Edge/Chromium em Windows. iPhone/Safari físico, outros navegadores e gerenciadores externos de senha não foram testados; atributos de autofill foram preservados e verificados.
- HEIC/HEIF e BMP não são suportados nesta infraestrutura. Viabilidade requer decoder adicional ou serviço dedicado, a ser avaliado sem enfraquecer validação.
- Remover uma referência não apaga fisicamente o objeto de mídia. Cancelar depois de o servidor terminar pode deixar objeto órfão. Falta rotina de limpeza com prazo de retenção e conferência de referências; não apagar objetos automaticamente que possam ser compartilhados.
- Deduplicação por conteúdo vale para a seleção atual; backend bloqueia URLs repetidas. Não existe deduplicação global persistente entre sessões ou de fotos visualmente iguais com bytes diferentes.
- Disco local precisa de volume persistente e backup. Trocar driver não migra fotos locais automaticamente. Antes de publicar fotos locais em Vercel, importar para Blob e atualizar referências em operação autorizada.
- Não há `.git` nesta pasta; branch, histórico, remotes e revisão de commits não puderam ser verificados. Nenhum commit foi criado. Relato histórico de credenciais em commits não foi revalidado; nenhuma credencial foi alterada nesta entrega.

## Deploy

1. Preservar backup do banco e da mídia do ambiente de destino; revisar estas alterações e PROJECT_CONTEXT.md. Não usar seed em produção.
2. Instalar com npm ci em Node compatível, mantendo package-lock e overrides; gerar Prisma pelo postinstall/build.
3. Configurar variáveis privadas e Blob público com escrita protegida. Não usar IMAGE_STORAGE_DRIVER=local na Vercel. Servidor próprio pode usar local com volume persistente e backup.
4. Aplicar `npm run db:migrate` no banco escolhido antes de servir a nova aplicação; a migration acrescenta array e copia capas sem apagar dados.
5. Executar lint, typecheck, build, test:security, test:media e npm audit. Em staging, provar JPG/PNG/WebP/AVIF, CRUD, upload/exibição pública e recuperação real de e-mail.
6. Publicar somente após autorização explícita. Validar logs sem segredos e monitorar falhas de armazenamento. Não foi feita publicação nesta tarefa.

## Rollback

1. Parar novas gravações no ambiente afetado e preservar banco, arquivos e objetos Blob.
2. Reimplantar a última versão funcional **mantendo Next 16.4.6 e as correções de segurança**; não restaurar indiscriminadamente o package-lock vulnerável do backup inicial.
3. Deixar a coluna imageUrls e seus dados no banco: a migration é aditiva e a versão anterior ainda usa imageUrl. Não executar DROP COLUMN, migrate reset ou apagar o volume/objetos.
4. Na interface antiga apenas a capa ficará visível; as demais referências continuam preservadas para retomar a galeria. Manter o driver e as URLs compatíveis com o ambiente.
5. Neste workspace, `.local/backup-before-image-update` contém fontes/configurações anteriores sem .env. Restaurar apenas os arquivos necessários, preservando credenciais, correções de autenticação da sessão anterior e dependências seguras; reconstruir e validar antes de reiniciar.

## Fontes técnicas verificadas

- [Vercel Blob SDK e token de escrita](https://vercel.com/docs/vercel-blob/using-blob-sdk).
- [Limites padrão de Functions](https://vercel.com/docs/functions/limitations) e [erro de payload/beta opcional](https://vercel.com/docs/errors/function_payload_too_large).
- [Sharp: instalação e capacidades dos binários](https://sharp.pixelplumbing.com/install/).
- [Advisory Next Image](https://github.com/advisories/GHSA-2464-fhr4-w9xw), [bypass SVG](https://github.com/advisories/GHSA-7qx7-33qx-rqx2) e [Zod](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).
- Guias da versão instalada em `node_modules/next/dist/docs/`: Route Handlers, Image e Environment Variables.
