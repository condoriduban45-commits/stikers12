# Backups

Esta carpeta queda vacía al descargar el ZIP: no se encontraron backups
previos en el workspace (ver `INFORME_AUDITORIA.md` §1).

Cree un respaldo con:

```powershell
.\scripts\backup.cmd
```

Genera `backups\sticker-pro_AAAA-MM-DD_HHmm.zip` excluyendo
`node_modules/`, `frontend/dist/`, `backend/uploads/` y
`backend/outputs/` (se regeneran). Si dispone del ZIP original anterior,
guárdelo también aquí antes de sobrescribir nada.
