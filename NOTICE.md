# Уведомления об использованных проектах

Расширение построено на открытом коде. Все использованные проекты распространяются под лицензией MIT;
тексты их уведомлений сохранены.

| Что | Откуда | Авторские права |
|---|---|---|
| `core/` — разбор, отрисовка и правка управляемых форм, панель свойств, проверка формы, разбор контекста конфигурации | [alonehobo/BslEdit](https://github.com/alonehobo/BslEdit), пакет `1c-preview-core` (1C Form Viewer) | © 2026 1c-form-viewer contributors — см. `core/LICENSE.BslEdit` |
| Модель элементов формы и правила вложенности в `core/form-edit.js`, проверки в `core/form-validate.js` | [Nikolay-Shirokov/cc-1c-skills](https://github.com/Nikolay-Shirokov/cc-1c-skills) (через BslEdit) | © 2025–2026 Nick Shirokov |
| Идеи интерфейса (дерево метаданных, панели Элементы / Реквизиты / Команды) | [yellow-hammer/vscode-1c-platform-tools](https://github.com/yellow-hammer/vscode-1c-platform-tools), [fsdolab/1c-agy-tools](https://github.com/fsdolab/1c-agy-tools) | © 2025 Ivan Karlo; © 2026 FSDO LAB |

Код этих двух последних проектов в расширение **не копировался**: они работают с форматом 1C:EDT (`Form.form`), а это расширение — с выгрузкой Конфигуратора (`Form.xml`).

Файлы `platform-85-assets.js` и `form-item-properties.js` в публичный репозиторий BslEdit не входят (содержат материалы 1С), поэтому в состав не включены: без них внешний вид близок к «Такси», а часть редких свойств редактируется без проверки значений.
