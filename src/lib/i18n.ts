"use client";

import { createContext, useContext } from "react";

export type Lang = "ru" | "en";

const translations = {
  // Header
  "app.title": { ru: "Tusovka", en: "Tusovka" },
  "app.subtitle": { ru: "Организатор мероприятий", en: "Event Organizer" },

  // Tabs
  "tab.events": { ru: "Тусовки", en: "Events" },
  "tab.users": { ru: "Пользователи", en: "Users" },
  "tab.templates": { ru: "Шаблоны", en: "Templates" },
  "tab.admin2": { ru: "Админка", en: "Admin" },
  "tab.statistics": { ru: "Статистика", en: "Statistics" },
  "tab.admin": { ru: "Админка", en: "Admin" },
  "tab.survey": { ru: "Опросник", en: "Survey" },

  // Event templates
  "templates.empty": { ru: "Пока нет шаблонов", en: "No templates yet" },
  "templates.subEvents": { ru: "События", en: "Events" },
  "templates.subDishes": { ru: "Блюда", en: "Dishes" },
  "templates.add": { ru: "Добавить", en: "Add" },
  "templates.cancel": { ru: "Отмена", en: "Cancel" },
  "templates.save": { ru: "Сохранить", en: "Save" },
  "templates.saveError": { ru: "Не удалось сохранить", en: "Could not save" },
  "templates.sections": { ru: "Разделы", en: "Sections" },
  "templates.defaultItems": { ru: "Вещи по умолчанию", en: "Default items" },
  "templates.none": { ru: "нет", en: "none" },
  "templates.addItem": { ru: "Добавить вещь", en: "Add item" },
  "templates.newTitle": { ru: "Новый шаблон события", en: "New event template" },
  "templates.editTitle": { ru: "Изменить шаблон", en: "Edit template" },
  "templates.name": { ru: "Название", en: "Name" },
  "templates.namePlaceholder": { ru: "Например: Шашлыки", en: "e.g. Barbecue" },
  "templates.blocks": { ru: "Разделы, которые создаются сразу", en: "Sections created right away" },
  "templates.equipmentNamePlaceholder": { ru: "Например: Котелок", en: "e.g. Pot" },
  "templates.equipmentQtyPlaceholder": { ru: "1 шт", en: "1 pc" },
  "templates.equipmentModeBring": { ru: "Взять своё", en: "Bring own" },
  "templates.equipmentModeBuy": { ru: "Купить", en: "Buy" },
  "templates.removeEquipment": { ru: "Убрать", en: "Remove" },
  "templates.deleteConfirm": { ru: "Удалить этот шаблон?", en: "Delete this template?" },
  "dishes.perPerson": { ru: "количество на одного человека", en: "amounts per person" },
  "dishes.empty": { ru: "Пока нет блюд", en: "No dishes yet" },
  "dishes.newTitle": { ru: "Новое блюдо", en: "New dish" },
  "dishes.editTitle": { ru: "Изменить блюдо", en: "Edit dish" },
  "dishes.namePlaceholder": { ru: "Например: Плов", en: "e.g. Pilaf" },
  "dishes.ingredients": { ru: "Продукты на одного человека", en: "Ingredients per person" },
  "dishes.productPlaceholder": { ru: "Продукт", en: "Product" },
  "dishes.qtyPlaceholder": { ru: "Кол-во", en: "Qty" },
  "dishes.unitDefault": { ru: "г", en: "g" },
  "dishes.unit": { ru: "Единица", en: "Unit" },
  "dishes.addProduct": { ru: "Добавить продукт", en: "Add product" },
  "dishes.remove": { ru: "Убрать", en: "Remove" },
  "dishes.deleteConfirm": { ru: "Удалить это блюдо?", en: "Delete this dish?" },
  "dishes.duplicate": { ru: "Блюдо с таким названием уже есть", en: "A dish with this name already exists" },
  "templates.edit": { ru: "Изменить", en: "Edit" },
  "templates.delete": { ru: "Удалить", en: "Delete" },
  "templates.eventType": { ru: "Тип тусовки", en: "Event type" },
  "templates.eventTypeNone": { ru: "Без типа", en: "No type" },
  "templates.eventTypeOptional": { ru: "Тип тусовки (необязательно)", en: "Event type (optional)" },

  // Auth
  "auth.login": { ru: "Вход", en: "Login" },
  "auth.min2chars": { ru: "Минимум 2 символа", en: "Minimum 2 characters" },
  "auth.telegram": { ru: "Войти через Telegram", en: "Log in with Telegram" },
  "auth.telegramHint": { ru: "Откроется бот — нажмите в нём «Подтвердить» и вернитесь сюда.", en: "The bot will open — tap “Confirm” there and come back here." },
  "auth.telegramWaiting": { ru: "Ждём подтверждения в Telegram…", en: "Waiting for confirmation in Telegram…" },
  "auth.telegramExpired": { ru: "Ссылка устарела. Попробуйте ещё раз.", en: "The link has expired. Please try again." },
  "auth.telegramTaken": { ru: "Этот Telegram уже привязан к другому аккаунту.", en: "This Telegram is already linked to another account." },
  "auth.telegramRetry": { ru: "Попробовать снова", en: "Try again" },
  "auth.telegramUnavailable": { ru: "Вход через Telegram сейчас недоступен.", en: "Telegram login is unavailable right now." },
  "users.linkTelegram": { ru: "Привязать Telegram", en: "Link Telegram" },
  "users.telegramLinked": { ru: "Telegram привязан", en: "Telegram linked" },
  "users.linkTelegramHint": { ru: "Привяжите Telegram, чтобы входить в этот аккаунт.", en: "Link Telegram to log in to this account." },

  // Events
  "event.new": { ru: "Создать тусовку", en: "Create event" },
  "event.createFirst": { ru: "Создать первый ивент", en: "Create first event" },
  "join.button": { ru: "Присоединиться к тусовке", en: "Join an event" },
  "join.code": { ru: "Номер тусовки", en: "Event number" },
  "join.codeHint": { ru: "6 цифр — спросите у организатора.", en: "6 digits — ask the organizer." },
  "join.passwordNeeded": { ru: "Тусовка «{title}» под паролем", en: "Event “{title}” is password-protected" },
  "join.password": { ru: "Пароль", en: "Password" },
  "join.submit": { ru: "Присоединиться", en: "Join" },
  "join.badCode": { ru: "Номер тусовки — 6 цифр", en: "The event number is 6 digits" },
  "join.notFound": { ru: "Тусовка с таким номером не найдена", en: "No event with this number" },
  "join.wrongPassword": { ru: "Неверный пароль", en: "Wrong password" },
  "join.tooMany": { ru: "Слишком много попыток, попробуйте через 15 минут", en: "Too many attempts, try again in 15 minutes" },
  "join.error": { ru: "Не удалось присоединиться", en: "Could not join" },
  "access.title": { ru: "Доступ", en: "Access" },
  "access.open": { ru: "Открытый", en: "Open" },
  "access.withPassword": { ru: "С паролем", en: "Password-protected" },
  "access.password": { ru: "Пароль", en: "Password" },
  "access.newPassword": { ru: "Новый пароль", en: "New password" },
  "access.passwordHint": { ru: "Друзьям понадобятся номер тусовки и этот пароль.", en: "Friends will need the event number and this password." },
  "access.passwordMin": { ru: "Пароль — минимум 4 символа", en: "Password must be at least 4 characters" },
  "access.code": { ru: "Номер тусовки", en: "Event number" },
  "access.shareHint": { ru: "Отправьте номер друзьям — они нажмут «Присоединиться к тусовке» на главной.", en: "Send the number to friends — they tap “Join an event” on the home page." },
  "access.copy": { ru: "Скопировать", en: "Copy" },
  "auth.unavailable": { ru: "Сервер не отвечает, пробуем ещё раз…", en: "The server is not responding, retrying…" },
  "access.copied": { ru: "Скопировано", en: "Copied" },
  "access.save": { ru: "Сохранить", en: "Save" },
  "access.saved": { ru: "Сохранено", en: "Saved" },
  "access.nowOpen": { ru: "Сейчас тусовка открытая", en: "The event is currently open" },
  "access.nowPassword": { ru: "Сейчас тусовка под паролем", en: "The event is currently password-protected" },
  "access.error": { ru: "Не удалось сохранить", en: "Could not save" },
  "event.noAccess": { ru: "Нет доступа к этой тусовке", en: "You don't have access to this event" },
  "event.noAccessHint": { ru: "Попросите у организатора номер и присоединитесь с главной страницы.", en: "Ask the organizer for the number and join from the home page." },
  "survey.conflictSome": { ru: "Часть данных была обновлена параллельно — мы подтянули свежую версию. Проверьте и сохраните ещё раз.", en: "Some data was changed by someone else — we loaded the latest version. Please check and save again." },
  "survey.conflictData": { ru: "Эти данные изменили параллельно — мы подтянули свежую версию.", en: "This data was changed by someone else — we loaded the latest version." },
  "survey.conflictBlock": { ru: "Этот блок изменили параллельно — мы подтянули свежую версию. Попробуйте добавить ещё раз.", en: "This block was changed by someone else — we loaded the latest version. Please try adding again." },
  "common.close": { ru: "закрыть", en: "close" },
  "stats.forEveryone": { ru: "для всех!", en: "for everyone!" },
  "stats.descriptionPlaceholder": { ru: "Описание мероприятия...", en: "Event description..." },
  "theme.system": { ru: "Тема как в системе", en: "Theme: follow system" },
  "theme.light": { ru: "Светлая тема", en: "Light theme" },
  "theme.dark": { ru: "Тёмная тема", en: "Dark theme" },
  "auth.logout": { ru: "Выйти", en: "Log out" },
  "people.title": { ru: "Участники", en: "Participants" },
  "people.add": { ru: "Добавить", en: "Add" },
  "people.remove": { ru: "Убрать", en: "Remove" },
  "people.invalid": { ru: "Некорректный @username", en: "Invalid @username" },
  "people.willInvite": { ru: "добавим, когда войдёт", en: "will join on first login" },
  "people.hint": { ru: "По @username в Telegram. Кто ещё не заходил в Tusovka — попадёт в тусовку при первом входе.", en: "By Telegram @username. People who haven't logged in yet will be added on their first login." },
  "admin2.allEvents": { ru: "Все тусовки", en: "All events" },
  "admin2.hint": { ru: "Только сводка — содержимое тусовок отсюда не открывается. Давно неактивные — сверху.", en: "Summary only — event contents can't be opened here. Least active first." },
  "admin2.loadError": { ru: "Не удалось загрузить список", en: "Could not load the list" },
  "admin2.lastActivity": { ru: "активность", en: "active" },
  "admin2.today": { ru: "сегодня", en: "today" },
  "admin2.daysAgo": { ru: "{n} дн. назад", en: "{n} days ago" },
  "admin2.creator": { ru: "Создатель", en: "Creator" },
  "admin2.created": { ru: "создана", en: "created" },
  "admin2.dates": { ru: "даты", en: "dates" },
  "admin2.deleteTitle": { ru: "Удалить тусовку", en: "Delete event" },
  "admin2.deleteWarning": { ru: "Тусовка «{title}» будет удалена со всеми данными: блоками, опросником, покупками. Участников: {n}. Отменить нельзя.", en: "Event “{title}” will be deleted with all its data: blocks, survey, purchases. Participants: {n}. This can't be undone." },
  "admin2.typeCode": { ru: "Введите номер тусовки ({code}) для подтверждения", en: "Type the event number ({code}) to confirm" },
  "admin2.confirmMismatch": { ru: "Номер не совпадает", en: "The number doesn't match" },
  "admin2.deleteForever": { ru: "Удалить навсегда", en: "Delete forever" },
  "event.noEventsHint": { ru: "Создайте новую тусовку или присоединитесь к друзьям по номеру.", en: "Create a new event or join friends by its number." },
  "event.noEvents": { ru: "Пока нет ни одного ивента", en: "No events yet" },
  "event.create": { ru: "Создать", en: "Create" },
  "event.delete": { ru: "Удалить", en: "Delete" },
  "event.title": { ru: "Название", en: "Title" },
  "event.description": { ru: "Описание (необязательно)", en: "Description (optional)" },
  "event.newEvent": { ru: "Новая тусовка", en: "New event" },
  "event.createError": { ru: "Ошибка создания ивента", en: "Error creating event" },
  "event.deleteConfirm": { ru: "Удалить этот ивент? Все его данные будут потеряны.", en: "Delete this event? All its data will be lost." },
  "event.deleteForbidden": { ru: "Удалить ивент может только его создатель", en: "Only the event creator can delete it" },
  "event.participants": { ru: "участн.", en: "members" },
  "event.addDescription": { ru: "Добавить описание", en: "Add description" },

  // Users
  "users.all": { ru: "Все пользователи", en: "All users" },
  "users.noUsers": { ru: "Пока никто не зарегистрировался", en: "No users registered yet" },
  "users.changeNickname": { ru: "Изменить никнейм", en: "Change nickname" },
  "users.deleteUser": { ru: "Удалить", en: "Delete" },
  "users.deleteConfirm": { ru: "Удалить этого пользователя? Все его данные будут потеряны.", en: "Delete this user? All their data will be lost." },

  // Admin
  "admin.title": { ru: "Админка", en: "Admin" },
  "admin.addBlock": { ru: "Добавить блок", en: "Add block" },
  "admin.addBlockTitle": { ru: "Добавить блок", en: "Add block" },
  "admin.noBlocks": { ru: "Добавьте блоки для настройки ивента", en: "Add blocks to set up the event" },
  "admin.add": { ru: "Добавить", en: "Add" },
  "admin.delete": { ru: "Удалить", en: "Delete" },
  "admin.save": { ru: "Сохранить", en: "Save" },
  "admin.cancel": { ru: "Отмена", en: "Cancel" },
  "admin.edit": { ru: "Изм.", en: "Edit" },
  "admin.del": { ru: "Уд.", en: "Del" },
  "admin.noItems": { ru: "Нет элементов. Нажмите \"Добавить\" чтобы начать.", en: "No items. Click \"Add\" to start." },
  "admin.import": { ru: "Импорт", en: "Import" },
  "admin.export": { ru: "Экспорт", en: "Export" },
  "admin.importTitle": { ru: "Импорт позиций", en: "Import items" },
  "admin.importHint": { ru: "Введите позиции, каждая с новой строки в формате:", en: "Enter items, one per line in format:" },
  "admin.importBtn": { ru: "Импортировать", en: "Import" },
  "admin.copied": { ru: "Скопировано!", en: "Copied!" },
  "admin.bringOwn": { ru: "Взять своё", en: "Bring your own" },
  "admin.buy": { ru: "Купить", en: "Buy" },
  "admin.car": { ru: "Машина", en: "Car" },
  "admin.other": { ru: "Другое", en: "Other" },
  "admin.forEveryone": { ru: "Для всех участников", en: "For all participants" },
  "admin.sharedFuel": { ru: "Средняя цена бензина для всех участников", en: "Average fuel price for all participants" },
  "admin.driverPays": { ru: "Водитель платит за бензин", en: "Driver pays for fuel" },
  "admin.itemType": { ru: "Тип позиции:", en: "Item type:" },
  "admin.transportType": { ru: "Тип транспорта:", en: "Transport type:" },
  "admin.someoneHas": { ru: "У кого-то есть эта вещь", en: "Someone has this item" },
  "admin.buyInStore": { ru: "Нужно купить в магазине", en: "Need to buy in store" },
  "admin.carWithSeats": { ru: "Автомобиль с местами", en: "Car with seats" },
  "admin.busTrainEtc": { ru: "Автобус, поезд и т.д.", en: "Bus, train, etc." },

  // Form placeholders
  "form.name": { ru: "Название", en: "Name" },
  "form.quantity": { ru: "Количество", en: "Quantity" },
  "form.whereToBuy": { ru: "Где купить", en: "Where to buy" },
  "form.price": { ru: "Цена", en: "Price" },
  "form.whoBought": { ru: "Кто купил?", en: "Who bought?" },
  "form.totalSeats": { ru: "Всего мест", en: "Total seats" },
  "form.departureDate": { ru: "День выезда", en: "Departure date" },
  "form.fuelCost": { ru: "Сумма за бензин", en: "Fuel cost" },
  "form.whoPaidFuel": { ru: "Кто заплатил за бензин?", en: "Who paid for fuel?" },
  "form.vacantSpots": { ru: "Вакантных мест", en: "Vacant spots" },
  "form.notes": { ru: "Примечания", en: "Notes" },

  // Date & Place
  "datePlace.startDate": { ru: "Дата начала", en: "Start date" },
  "datePlace.startTime": { ru: "Время начала", en: "Start time" },
  "datePlace.endDate": { ru: "Дата окончания", en: "End date" },
  "datePlace.endTime": { ru: "Время окончания", en: "End time" },
  "datePlace.place": { ru: "Место проведения", en: "Venue" },

  // Survey
  "survey.title": { ru: "Опросник", en: "Survey" },
  "survey.attendance": { ru: "Участие", en: "Attendance" },
  "survey.areYouGoing": { ru: "Вы идёте?", en: "Are you going?" },
  "survey.yes": { ru: "Да", en: "Yes" },
  "survey.no": { ru: "Нет", en: "No" },
  "survey.notSure": { ru: "Не уверен", en: "Not sure" },
  "survey.arrivalDate": { ru: "Дата приезда", en: "Arrival date" },
  "survey.departureDate": { ru: "Дата отъезда", en: "Departure date" },
  "survey.datesNotSet": { ru: "Даты мероприятия ещё не указаны в админке (блок \"Дата и место\")", en: "Event dates not set in admin (\"Date & Place\" block)" },
  "survey.save": { ru: "Сохранить ответы", en: "Save answers" },
  "survey.saving": { ru: "Сохранение...", en: "Saving..." },
  "survey.loginRequired": { ru: "Войдите для прохождения опросника", en: "Login to fill the survey" },
  "survey.whatDrink": { ru: "Что вы пьёте?", en: "What do you drink?" },
  "survey.all": { ru: "Всё", en: "Everything" },
  "survey.dontDrink": { ru: "Не пью", en: "Don't drink" },
  "survey.drinkOnly": { ru: "Пью только...", en: "I only drink..." },
  "survey.selectDrinks": { ru: "Выберите что вы пьёте:", en: "Select what you drink:" },
  "survey.howTravel": { ru: "Как вы добираетесь?", en: "How are you getting there?" },
  "survey.passenger": { ru: "Пассажиром", en: "As passenger" },
  "survey.selfTravel": { ru: "Своим ходом", en: "On my own" },
  "survey.noCars": { ru: "(нет машин)", en: "(no cars)" },
  "survey.availableCars": { ru: "Доступные машины:", en: "Available cars:" },
  "survey.otherTransport": { ru: "Другие варианты транспорта:", en: "Other transport options:" },
  "survey.freeSpots": { ru: "свободных мест", en: "free spots" },
  "survey.noSpots": { ru: "Мест нет", en: "No spots" },
  "survey.sit": { ru: "Сесть", en: "Join" },
  "survey.seatsTaken": { ru: "Свободных мест здесь больше нет", en: "No free spots left here" },
  "survey.cancelSeat": { ru: "Отменить", en: "Cancel" },
  "survey.chooseTent": { ru: "Выберите палатку", en: "Choose a tent" },
  "survey.take": { ru: "Занять", en: "Take" },
  "survey.markBring": { ru: "Отметьте что вы можете взять с собой", en: "Mark what you can bring" },
  "survey.bring": { ru: "Беру", en: "I'll bring" },
  "survey.dontBring": { ru: "Не беру", en: "Not bringing" },
  "survey.joinFunding": { ru: "Хотите участвовать в складчине?", en: "Want to chip in?" },
  "survey.joinBtn": { ru: "Участвую", en: "I'm in" },
  "survey.leaveBtn": { ru: "Отказаться", en: "Opt out" },
  "survey.notJoinBtn": { ru: "Не участвую", en: "Not joining" },
  "survey.plannedActivities": { ru: "Запланированные мероприятия", en: "Planned activities" },

  // Statistics
  "stats.participants": { ru: "Участники", en: "Participants" },
  "stats.finances": { ru: "Финансы", en: "Finances" },
  "stats.totalSpent": { ru: "Общие затраты", en: "Total spent" },
  "stats.purchases": { ru: "Покупки", en: "Purchases" },
  "stats.debt": { ru: "Должок", en: "Debt" },
  "stats.alcohol": { ru: "Алкоголь", en: "Alcohol" },
  "stats.pyroFilm": { ru: "Пиро/Плёнка", en: "Pyro/Film" },
  "stats.fuel": { ru: "Бензин", en: "Fuel" },
  "stats.total": { ru: "Итого", en: "Total" },
  "stats.owesTo": { ru: "Кому торчишь?", en: "Who do you owe?" },
  "stats.owedBack": { ru: "Ему должны вернуть", en: "Owed back" },
  "stats.owesLabel": { ru: "Кому торчишь:", en: "Owes to:" },
  "stats.notGoing": { ru: "не идёт", en: "not going" },
  "stats.noItems": { ru: "Нет элементов", en: "No items" },
  "stats.nobodyBrings": { ru: "Никто не берёт!", en: "Nobody brings!" },
  "stats.refresh": { ru: "Обновить данные", en: "Refresh data" },
  "stats.dateAndPlace": { ru: "Дата и место", en: "Date & Place" },
  "stats.brings": { ru: "берёт", en: "brings" },
  "stats.booked": { ru: "бронь", en: "booked" },
  "stats.rides": { ru: "едет", en: "rides" },
  "stats.participates": { ru: "участвует", en: "participates" },
  "stats.oweHim": { ru: "Ему должны", en: "Owed to them" },

  // Block types (label)
  "block.datePlace": { ru: "Дата и место", en: "Date & Place" },
  "block.food": { ru: "Еда", en: "Food" },
  "block.menu": { ru: "Меню", en: "Menu" },
  "block.alcohol": { ru: "Алкоголь", en: "Alcohol" },
  "block.tent": { ru: "Палатки", en: "Tents" },
  "block.equipment": { ru: "Оснастка", en: "Equipment" },
  "block.transport": { ru: "Транспорт", en: "Transport" },
  "block.pyrotechnics": { ru: "Пиротехника", en: "Pyrotechnics" },
  "block.film": { ru: "Фотоплёнка", en: "Film" },
  "block.dayFood": { ru: "Паёк", en: "Day rations" },
  "block.activities": { ru: "Мероприятия", en: "Activities" },
  "block.afterparty": { ru: "Комментарии афтепати", en: "Afterparty notes" },
  "block.custom": { ru: "Пользовательский", en: "Custom" },

  // Block default titles
  "blockTitle.date_place": { ru: "Дата и место", en: "Date & Place" },
  "blockTitle.food": { ru: "Еда и продукты", en: "Food & Groceries" },
  "blockTitle.menu": { ru: "Меню", en: "Menu" },
  "blockTitle.alcohol": { ru: "Алкоголь", en: "Alcohol" },
  "blockTitle.tent": { ru: "Палатки и ночлег", en: "Tents & Lodging" },
  "blockTitle.equipment": { ru: "Материалы и оснастка", en: "Supplies & Equipment" },
  "blockTitle.transport": { ru: "Транспорт", en: "Transport" },
  "blockTitle.pyrotechnics": { ru: "Пиротехника", en: "Pyrotechnics" },
  "blockTitle.film": { ru: "Фотоплёнка", en: "Film" },
  "blockTitle.day_food": { ru: "Паёк на день", en: "Daily Rations" },
  "blockTitle.activities": { ru: "События и мероприятия", en: "Events & Activities" },
  "blockTitle.afterparty": { ru: "Комментарии афтепати", en: "Afterparty notes" },
  "blockTitle.custom": { ru: "Новый блок", en: "New Block" },

  // Afterparty block
  "afterparty.placeholder": { ru: "Что улучшить в следующий раз? Чего было много/мало?", en: "What to improve next time? Too much / too little of what?" },
  "afterparty.empty": { ru: "Пока нет комментариев", en: "No comments yet" },

  // Menu block
  "menu.expand": { ru: "Развернуть меню", en: "Expand menu" },
  "menu.collapse": { ru: "Свернуть меню", en: "Collapse menu" },
  "menu.breakfast": { ru: "Завтрак", en: "Breakfast" },
  "menu.lunch": { ru: "Обед", en: "Lunch" },
  "menu.dinner": { ru: "Ужин", en: "Dinner" },
  "menu.addOwn": { ru: "Добавить своё", en: "Add your own" },
  "menu.add": { ru: "Добавить", en: "Add" },
  "menu.cancel": { ru: "Отмена", en: "Cancel" },
  "menu.placeholder": { ru: "Например: шашлык", en: "e.g. shashlik" },
  "menu.empty": { ru: "Пока нет предложений", en: "No suggestions yet" },
  "menu.byAdmin": { ru: "от админа", en: "by admin" },
  "menu.noDates": { ru: "Сначала задайте даты события в блоке «Дата и место».", en: "Please set event dates in the Date & Place block first." },

  // Statistics extra
  "stats.name": { ru: "Имя", en: "Name" },
  "stats.notGoingLabel": { ru: "не идёт", en: "not going" },
  "stats.owedBackAmount": { ru: "Ему должны вернуть", en: "Owed back" },
  "stats.oweHimShort": { ru: "Ему должны", en: "Owed to them" },

  // Admin extra
  "admin.importPlaceholder": { ru: "Вставьте список позиций...", en: "Paste items list..." },
  "admin.noItemsHint": { ru: "Нет элементов. Нажмите \"Добавить\" чтобы начать.", en: "No items. Click \"Add\" to start." },

  // Common
  "common.back": { ru: "← Назад", en: "← Back" },
  "common.price": { ru: "Цена", en: "Price" },
  "common.priceLabel": { ru: "Цена", en: "Price" },
  "common.forAll": { ru: "Для всех", en: "For all" },
  "common.departure": { ru: "Выезд", en: "Departure" },
  "common.fuelLabel": { ru: "Бензин", en: "Fuel" },
  "common.expand": { ru: "Развернуть", en: "Expand" },
  "common.collapse": { ru: "Свернуть", en: "Collapse" },
  "common.itemsCount": { ru: "позиций", en: "items" },

  // Alcohol — "my proposal"
  "alcohol.myProposal": { ru: "Моё предложение", en: "My suggestion" },
  "alcohol.proposalNamePlaceholder": { ru: "Например: Шампанское Dom Perignon", en: "e.g.: Dom Perignon Champagne" },
  "alcohol.proposalQtyPlaceholder": { ru: "Количество (необязательно)", en: "Quantity (optional)" },
  "alcohol.proposalAdd": { ru: "Добавить", en: "Add" },
  "alcohol.proposalCancel": { ru: "Отмена", en: "Cancel" },

  // Food — wishes & list
  "food.wishesTitle": { ru: "Пожелания по продуктам", en: "Food wishes" },
  "food.wishesPlaceholder": { ru: "Пожелания по еде", en: "Food wishes" },
  "food.addWishBtn": { ru: "Добавить пожелание по еде", en: "Add a food wish" },
  "food.editWishBtn": { ru: "Изменить пожелание", en: "Edit wish" },
  "food.saveWishBtn": { ru: "Добавить", en: "Add" },
  "food.cancelWishBtn": { ru: "Отмена", en: "Cancel" },
  "food.yourWish": { ru: "Ваше пожелание:", en: "Your wish:" },

  // AI shopping list
  "ai.createShoppingList": { ru: "Создать список покупок", en: "Create shopping list" },
  "ai.generating": { ru: "ИИ думает…", en: "AI is thinking…" },
  "ai.modalTitle": { ru: "Список покупок от ИИ", en: "AI shopping list" },
  "ai.empty": { ru: "ИИ ничего не предложил.", en: "AI returned no items." },
  "ai.rationaleLabel": { ru: "Пояснение от ИИ", en: "AI rationale" },
  "ai.metaAttending": { ru: "Идут участников", en: "Attending" },
  "ai.metaMenu": { ru: "Блюд в меню", en: "Menu items" },
  "ai.metaNorms": { ru: "Нормы из справочника блюд", en: "Dish directory norms" },
  "ai.metaNormsYes": { ru: "учтены", en: "applied" },
  "ai.metaNormsNo": { ru: "не найдены", en: "not found" },
  "ai.metaPastComments": { ru: "Замечаний афтепати учтено", en: "Past comments used" },
  "ai.colName": { ru: "Продукт", en: "Product" },
  "ai.colQty": { ru: "Кол-во", en: "Qty" },
  "ai.colNotes": { ru: "Для блюда", en: "For dish" },
  "ai.addRow": { ru: "+ Добавить строку", en: "+ Add row" },
  "ai.approve": { ru: "Одобрить и сохранить", en: "Approve & save" },
  "ai.regenerate": { ru: "Перегенерировать", en: "Regenerate" },
  "ai.close": { ru: "Закрыть", en: "Close" },
  "ai.errorNoMenu": {
    ru: "В блоке Меню нет блюд. Сначала добавьте хотя бы одно блюдо.",
    en: "Menu block has no dishes. Add at least one first.",
  },
  "ai.errorGeneric": { ru: "Ошибка ИИ", en: "AI error" },
  "ai.saving": { ru: "Сохраняю…", en: "Saving…" },
  "ai.savedToFood": {
    ru: "Список загружен в блок «Еда и продукты»",
    en: "Saved to “Food & Groceries” block",
  },
  "ai.extraHintLabel": {
    ru: "Дополнительные пожелания (необязательно)",
    en: "Extra instructions (optional)",
  },
  "ai.extraHintPlaceholder": {
    ru: "Например: меньше мяса, добавить сладкое",
    en: "e.g.: less meat, add sweets",
  },
} as const;

type TranslationKey = keyof typeof translations;

// Название блока на нужном языке. Блоки хранят название в базе на том языке,
// на котором их создали; стандартные названия переводим, свои — оставляем как есть.
const BLOCK_LABEL_KEYS: Record<string, string> = {
  date_place: "block.datePlace", food: "block.food", menu: "block.menu",
  alcohol: "block.alcohol", tent: "block.tent", equipment: "block.equipment",
  transport: "block.transport", pyrotechnics: "block.pyrotechnics", film: "block.film",
  day_food: "block.dayFood", activities: "block.activities",
  afterparty: "block.afterparty", custom: "block.custom",
};

export function blockTitle(type: string, title: string, lang: Lang): string {
  const titleKey = `blockTitle.${type}` as TranslationKey;
  const labelKey = BLOCK_LABEL_KEYS[type] as TranslationKey | undefined;
  if (!translations[titleKey]) return title;
  const known = [translations[titleKey].ru, translations[titleKey].en];
  if (labelKey && translations[labelKey]) {
    known.push(translations[labelKey].ru, translations[labelKey].en);
  }
  const normalized = title.trim().toLowerCase();
  return known.some((k) => k.toLowerCase() === normalized) ? translations[titleKey][lang] : title;
}

export function blockTypeLabel(type: string, lang: Lang): string {
  const key = BLOCK_LABEL_KEYS[type] as TranslationKey | undefined;
  return key && translations[key] ? translations[key][lang] : type;
}

export function t(key: TranslationKey, lang: Lang): string {
  return translations[key]?.[lang] || key;
}

export const LangContext = createContext<{
  lang: Lang;
  setLang: (lang: Lang) => void;
}>({
  lang: "ru",
  setLang: () => {},
});

export function useLang() {
  return useContext(LangContext);
}
