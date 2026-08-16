# GeoSonda

App de campo para sondagem geotécnica (SPT / rotativa), Boletim Diário de Sondagem (BDS)
com cálculo automático de Recuperação e RQD, construído em React + Tailwind seguindo o
Material Design do Google. Responsivo para desktop e smartphone.

## Como rodar

```bash
npm install
npm run dev
```

Abra o endereço mostrado no terminal (normalmente `http://localhost:5173`).
Como o `server.host` está configurado como `true`, o app também fica acessível
por outros dispositivos na mesma rede (ex: celular) pelo IP local mostrado no terminal.

## Build de produção

```bash
npm run build
npm run preview
```

Os arquivos finais ficam em `dist/`, prontos para publicar em qualquer hospedagem
estática (Vercel, Netlify, GitHub Pages etc.) e gerar um link público.

## Estrutura

- `src/App.jsx` — aplicação completa (painel, cadastro de furo, boletim diário, histórico).
- `src/main.jsx` — ponto de entrada React.
- `src/index.css` — diretivas Tailwind + fonte Roboto.
- Dados são salvos no `localStorage` do navegador (furos e boletins).

## Próximos passos sugeridos no Claude Code

- Pedir para separar `App.jsx` em componentes menores por pasta (`src/components/`).
- Adicionar exportação do boletim para PDF.
- Trocar `localStorage` por um backend (Supabase, Firebase) se precisar de dados
  compartilhados entre vários usuários/dispositivos.
