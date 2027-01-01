<p><picture>
  <source media="(max-width: 600px)" srcset="docs/banner-phone.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg">
  <img src="docs/banner-light.svg" width="100%" alt="WISP в браузере: расширение для Chrome и Edge">
</picture></p>

Расширение для Chrome и Edge на Windows. Вставляете ссылку подписки, выбираете сервер, и через VPN идёт только браузер. Игры, Telegram и остальные программы работают как обычно.

Сделано для [WISP](https://mywisp.uk), но понимает и другие подписки: в формате Xray JSON, списком ссылок `vless`, `trojan`, `ss` и `vmess` или с конфигом Mihomo.

<p align="center"><img src="docs/window.webp" width="860" alt="Окошко расширения: серверы с ядром Xray, группы с ядром Mihomo, выбор сервера для YouTube"></p>

> [!NOTE]
> Браузер сам не умеет VLESS. Поэтому вместе с расширением ставится помощник: программа без окна, которая запускает [Xray](https://github.com/XTLS/Xray-core) или [Mihomo](https://github.com/MetaCubeX/mihomo). В магазине Chrome расширения нет, его добавляют вручную.

## Установка

Нужны Windows 10 или 11 и ссылка подписки.

1. Скачайте [`WISP-VPN.exe`](https://github.com/KimberlyWay/wisp-browser/releases/latest/download/WISP-VPN.exe) и запустите. Если Windows покажет предупреждение, нажмите *Подробнее* → *Выполнить в любом случае*: у файла нет платной подписи.
2. Нажмите **Установить**. Установщик покажет следующие шаги, адрес и путь копируются в нём кнопкой.
3. Откройте в браузере `chrome://extensions` и включите **Режим разработчика**.
4. Нажмите *Загрузить распакованное расширение*, вставьте путь в поле *Папка* и нажмите *Выбор папки*.
5. Скопируйте ссылку подписки, откройте WISP VPN через значок пазла и нажмите **Вставить из буфера**.

Режим разработчика не выключайте: без него браузер отключит расширение. Права администратора не нужны, скачанный файл потом можно удалить.

**Обновление:** само, см. ниже. Можно и руками: запустите новый `WISP-VPN.exe` и откройте окошко. Подписки и настройки останутся.

**Удаление:** уберите расширение в браузере, затем *Параметры* → *Приложения* → *WISP VPN* → *Удалить*.

<details>
<summary><b>Если не работает</b></summary>

- **Расширение пропало из браузера.** Запустите `WISP-VPN.exe` ещё раз: в конце он покажет путь и шаги. Подписку нужно будет вставить заново.
- **«Нужен помощник».** Запустите `WISP-VPN.exe` ещё раз и нажмите в окошке «Проверить». Если не помогло, антивирус мог убрать `xray.exe` или `node.exe` из папки `%LOCALAPPDATA%\WISP-VPN`. Верните файл и добавьте папку в исключения.
- **«Прокси браузера занят другим расширением».** Отключите другие VPN-расширения.
- **Сервер не отвечает.** Выберите другой в списке.
- **Нужна поддержка.** Шестерёнка → «Отчёт для поддержки» → «Скопировать». Ссылок, ключей и посещённых сайтов в нём нет.

</details>

## Что умеет

- **Несколько подписок.** Обновляются сами так часто, как просит провайдер. Их можно закрепить, свернуть и переименовать.
- **Два ядра на выбор.** Xray показывает серверы списком. Mihomo берёт из той же подписки группы и правила провайдера: можно выбрать свой сервер для YouTube, Discord и остальных, есть группы `smart`. Переключается в «Настройки» → «Ядро», при первом включении скачается 33 МБ.
- **Пинг каждого сервера** через VPN, по TCP или ICMP. Числом или шкалой.
- **Список «Напрямую»** для сайтов, которым VPN не нужен. Для остальных действуют маршруты из подписки.
- **«Не выпускать без VPN».** Если связь оборвётся, сайты через VPN не откроются, пока он не вернётся.
- **Работает рядом с другим VPN.** Если на компьютере уже включён VPN, к серверам с IP-адресом расширение идёт мимо него.
- **WebRTC** не показывает настоящий адрес, пока VPN включён.
- **Обновляется само** с GitHub. Когда VPN выключен, новая версия ставится незаметно. Когда включён, в окошке появляется кнопка «Обновить». Можно отключить в настройках.
- <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> включает и выключает VPN.
- **Живой снимок** с [mywisp.uk](https://mywisp.uk/) вместо кнопки: его можно потянуть за край. Если выключить в настройках «Новогоднее оформление», вместо снега и гирлянды будет ночной лес со звездопадом.

<details>
<summary><b>Какие заголовки подписки понимает</b></summary>

Названия те же, что у [Happ](https://www.happ.su/main/dev-docs/app-management). Выбор человека в настройках важнее заголовка.

| Заголовки | Что делают |
|---|---|
| `profile-title`, `subscription-userinfo`, `subscription-refill-date` | Имя, трафик, срок и дата сброса |
| `profile-update-interval`, `subscription-auto-update-enable`, `subscription-auto-update-open-enable` | Как часто обновлять подписку |
| `announce`, `announce-url`, `support-url`, `profile-web-page-url`, `subscription-renew-url` | Объявление и ссылки под значком ⓘ |
| `sub-info-text`, `sub-info-color`, `sub-info-button-text`, `sub-info-button-link` | Полоска с сообщением на карточке |
| `sub-expire`, `sub-expire-button-link` | Предупреждение за три дня до конца |
| `notify-expire-days`, `notify-traffic-percent`, `notification-subs-expire` | Уведомления о сроке и трафике |
| `fallback-url`, `new-url`, `new-domain`, `change-user-agent` | Запасной адрес и переезд подписки |
| `ping-type`, `ping-result`, `check-url-via-proxy`, `proxy-ping-timeout`, `subscription-ping-onopen-enabled` | Как мерить и показывать пинг |
| `subscriptions-sort-type`, `subscription-pin`, `subscriptions-collapse`, `subscriptions-expand-now` | Порядок и вид списка |
| `subscription-autoconnect`, `subscription-autoconnect-type` | Подключение при запуске браузера |
| `exclude-routes`, `exclude-routes-set` | Адреса, которые идут напрямую |

Настройки для TUN, фрагментации, отдельных программ и тем iOS не поддерживаются: в браузере им нет применения.

</details>

## Куда подключается

| Адрес | Зачем |
|---|---|
| Ссылка подписки | Список серверов. С запросом уходят случайный номер устройства и версия Windows: по ним провайдер считает устройства |
| Серверы подписки | Сам VPN и пинг |
| `gstatic.com/generate_204` | Через VPN: проверка связи и пинг |
| `cloudflare.com/cdn-cgi/trace` | Через VPN: отвечает ли сервер |
| `github.com` | Раз в шесть часов: какая версия последняя. Если есть новая, оттуда скачивается установщик, и его сумма сверяется с указанной в выпуске |
| `77.88.8.8` | Только если включён другой VPN: найти настоящую сетевую карту. С Mihomo ещё и `8.8.8.8`: узнать адреса сайтов мимо этого VPN |
| Адреса из конфига Mihomo | Только с этим ядром: списки правил, DNS и значки групп, которые указал провайдер |

Посещённые сайты никуда не записываются. Подписки и ключи лежат на компьютере в `%LOCALAPPDATA%\WISP-VPN` и в хранилище расширения. Они не зашифрованы, эту папку никому не отдавайте.

## Как устроено

| Путь | Что там |
|---|---|
| [`extension`](extension) | Расширение: окошко, прокси браузера, подписки, уведомления |
| [`helper.js`](helper.js) | Помощник: загружает подписку, собирает настройки Xray, запускает его и меряет пинг |
| [`mihomo.js`](mihomo.js) | Второе ядро: скачивание, запуск с конфигом провайдера, группы и их пинг. TUN, открытые порты и доступ из сети из чужого конфига убираются |
| [`links.js`](links.js) | Разбор ссылок `vless`, `trojan`, `ss` и `vmess` |
| [`update.js`](update.js) | Обновление: последняя версия, скачивание, проверка суммы, запуск установщика |
| [`pack`](pack) | Установщик, его сборка и проверка |

Браузер запускает помощника сам и общается с ним через [native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging). Когда VPN выключен, помощник через минуту закрывается.

## Сборка

Нужен [Node.js](https://nodejs.org) 26. Библиотек нет.

```powershell
node pack/xray.js                # скачать Xray и сверить сумму
node install.js                  # запустить из исходников: потом добавить папку extension в браузер
node pack/build.js               # собрать WISP-VPN.exe, Inno Setup скачается сам
```

Установщик в [выпусках](https://github.com/KimberlyWay/wisp-browser/releases) собирает [GitHub Actions](.github/workflows/release.yml) из этого кода. Там же он ставится на чистую Windows, открывается в Chrome и Edge, обновляет себя с GitHub и удаляется.

## Чего нет

- Linux и macOS.
- Hysteria 2 с ядром Xray: такие ссылки пропускаются.

## Лицензия

[GPL-3.0](LICENSE). Чужое внутри: [Xray](https://github.com/XTLS/Xray-core) (MPL-2.0) со списками [v2fly](https://github.com/v2fly), по желанию скачивается [Prizrak-Core](https://github.com/legiz-ru/Prizrak-Core), сборка Mihomo (GPL-3.0), с моделью из [vernesong/mihomo](https://github.com/vernesong/mihomo) (GPL-3.0), [Node.js](https://github.com/nodejs/node/blob/main/LICENSE) (MIT), шрифты [Unbounded](https://github.com/googlefonts/unbounded) и [Manrope](https://github.com/googlefonts/manrope) (OFL-1.1), флаги [Twemoji](https://github.com/jdecked/twemoji) (CC BY 4.0) в шрифте от [TalkJS](https://github.com/talkjs/country-flag-emoji-polyfill) (MIT), значки [Lucide](https://lucide.dev) (ISC). Установщик сделан на [Inno Setup](https://jrsoftware.org/isinfo.php).
