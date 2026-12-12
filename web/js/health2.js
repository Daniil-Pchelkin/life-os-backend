/* =================================================================
   ZDOROVE MODULE (health2.js)
   ================================================================= */
(function () {
    "use strict";

    window.__H2_SYMPTOM_ROWS = window.__H2_SYMPTOM_ROWS || [];
    (function (R) {
        R.push(

        ["fever", "Температура", "body", "temp"],
        ["subfebrile", "Температура 37–38", "body", "temp"],
        ["fever_high", "Температура выше 39", "body", "temp", 1],
        ["chills", "Озноб", "body", "temp"],
        ["sweating", "Потливость", "body", "temp"],
        ["feverish_3_days", "Температура держится 3 дня", "body", "temp"],
        ["fever_long", "Температура больше недели", "body", "temp"],
        ["headache", "Болит голова", "body", "head"],
        ["head_throbbing", "Пульсирующая боль в голове", "body", "head"],
        ["head_one_side", "Боль с одной стороны головы", "body", "head"],
        ["head_pressure", "Голова как в тисках", "body", "head"],
        ["morning_headache", "Болит голова утром", "body", "head"],
        ["thunder_head", "Внезапная очень сильная боль", "body", "head", 1],
        ["neck_stiff", "Не согнуть шею", "body", "head", 1],
        ["vision_blur", "Мутнеет в глазах", "body", "head"],
        ["light_hurts", "Свет бьёт по глазам", "body", "head"],
        ["sound_hurts", "Звуки раздражают", "body", "head"],
        ["halo_around", "Радужные круги перед глазами", "body", "head"],
        ["head_after_stress", "Голова болит после нагрузки", "body", "head"],
        ["head_half_day", "Боль держится полдня", "body", "head"],
        ["dizziness", "Головокружение", "body", "neuro"],
        ["vertigo_episode", "Всё вращается", "body", "neuro"],
        ["faint", "Была потеря сознания", "body", "neuro", 1],
        ["unconscious", "Сознание спутано", "body", "neuro", 1],
        ["seizure", "Был приступ с судорогами", "body", "neuro", 1],
        ["face_droop", "Перекос лица", "body", "neuro", 1],
        ["speech_loss", "Не получается говорить", "body", "neuro", 1],
        ["weak_side", "Слабость в руке или ноге", "body", "neuro", 1],
        ["tingling", "Покалывание в руках и ногах", "body", "neuro"],
        ["memory_loss", "Провалы в памяти", "body", "neuro"],
        ["movement_hard", "Трудно двигаться", "body", "neuro"],
        ["word_search", "Не могу подобрать слова", "body", "neuro"],
        ["balance_bad", "Плохо держу равновесие", "body", "neuro"],
        ["tremor", "Трясутся руки", "body", "neuro"],
        ["legs_restless", "Ноги не лежат на месте", "body", "neuro"],
        ["night_sweat", "Проливной пот ночью", "body", "neuro"],
        ["dyspnea", "Задыхаюсь", "body", "resp"],
        ["dyspnea_rest", "Задыхаюсь в покое", "body", "resp", 1],
        ["dyspnea_night", "Ночью не хватает воздуха", "body", "resp"],
        ["cough", "Кашель", "body", "resp"],
        ["cough_dry", "Кашель сухой", "body", "resp"],
        ["cough_wet", "Кашель с мокротой", "body", "resp"],
        ["cough_long", "Кашель больше двух недель", "body", "resp"],
        ["cough_blood", "Кровь при кашле", "body", "resp", 1],
        ["runny_nose", "Насморк", "body", "resp"],
        ["stuffed_nose", "Заложен нос", "body", "resp"],
        ["sneeze", "Чихаю", "body", "resp"],
        ["sore_throat", "Болит горло", "body", "resp"],
        ["swallow_hard", "Больно глотать", "body", "resp"],
        ["hoarse", "Осип голос", "body", "resp"],
        ["wheeze", "Свистит в груди", "body", "resp"],
        ["chest_tight", "Сдавливает в груди", "body", "resp"],
        ["sinus_pain", "Пазухи носа болят", "body", "resp"],
        ["ear_pain", "Болит ухо", "body", "resp"],
        ["ear_noise", "Шум в ушах", "body", "resp"],
        ["taste_smell", "Пропали вкус и запах", "body", "resp"],
        ["breath_noise", "Слышно дыхание" , "body", "resp"],
        ["oxygen_low", "Пульсоксиметр низкий" , "body", "resp"],
        ["chest_pain", "Боль в груди", "body", "cardio", 1],
        ["chest_pain_left", "Боль в груди отдаёт в руку", "body", "cardio", 1],
        ["palpitations", "Сильное сердцебиение", "body", "cardio"],
        ["pulse_fast", "Пульс выше 100", "body", "cardio"],
        ["pressure_high", "Давление выше 140", "body", "cardio"],
        ["pressure_low", "Давление ниже 100", "body", "cardio"],
        ["cold_sweat", "Холодный пот", "body", "cardio"],
        ["swollen_legs", "Отекают ноги", "body", "cardio"],
        ["heart_ache_calm", "Сердце ноет в покое", "body", "cardio"],
        ["heart_after_load", "Сердце сжимает после нагрузки", "body", "cardio"],
        ["belly_ache", "Болит живот", "body", "gi"],
        ["belly_upper", "Болит под ложечкой", "body", "gi"],
        ["belly_right", "Болит справа внизу живота", "body", "gi"],
        ["belly_left", "Болит слева в животе", "body", "gi"],
        ["belly_stab", "Боль острая как нож", "body", "gi"],
        ["heartburn", "Изжога", "body", "gi"],
        ["sour_taste", "Кислый привкус во рту", "body", "gi"],
        ["nausea", "Тошнит", "body", "gi"],
        ["vomit", "Рвота", "body", "gi"],
        ["vomit_blood", "Кровь в рвоте", "body", "gi", 1],
        ["spoiled_food", "Ел подозрительную еду", "body", "gi"],
        ["diarrhea", "Диарея", "body", "gi"],
        ["constipation", "Запор", "body", "gi"],
        ["bloating", "Вздутие", "body", "gi"],
        ["blood_stool", "Кровь в стуле", "body", "gi", 1],
        ["black_stool", "Чёрный стул", "body", "gi", 1],
        ["pain_defecation", "Больно ходить в туалет", "body", "gi"],
        ["belly_after_food", "Болит после еды", "body", "gi"],
        ["pain_urine", "Больно мочиться", "body", "uro"],
        ["freq_urine", "Часто хожу в туалет", "body", "uro"],
        ["no_urine", "Моча не идёт", "body", "uro", 1],
        ["blood_urine", "Кровь в моче", "body", "uro", 1],
        ["dark_urine", "Тёмная моча", "body", "uro"],
        ["flank_pain", "Боль в пояснице сбоку", "body", "uro"],
        ["urine_smell", "Моча с запахом", "body", "uro"],
        ["discharge", "Выделения", "body", "uro"],
        ["pelvic_pain", "Тянет внизу живота", "body", "uro"],
        ["back_pain", "Болит спина", "body", "skel"],
        ["neck_pain", "Болит шея", "body", "skel"],
        ["back_pain_left", "Ломит с одной стороны спины", "body", "skel"],
        ["back_after_sleep", "Спина болит после сна", "body", "skel"],
        ["sciatica", "Болит в ногу по задней стороне", "body", "skel"],
        ["joint_pain", "Болят суставы", "body", "skel"],
        ["joint_swell", "Сустав опух", "body", "skel"],
        ["joint_hot", "Сустав горячий", "body", "skel"],
        ["joint_morning", "Суставы скованы утром", "body", "skel"],
        ["toe_pain", "Болит сустав большого пальца", "body", "skel"],
        ["muscle_ache", "Ломота в мышцах", "body", "skel"],
        ["fingers_numb", "Немеют пальцы", "body", "skel"],
        ["long_sitting", "Долго сижу за столом", "body", "skel"],
        ["bruise", "Был удар или падение", "body", "skel"],
        ["swell_injury", "Опухоль после удара", "body", "skel"],
        ["cant_put_weight", "Не наступить на ногу", "body", "skel"],
        ["rash", "Сыпь", "body", "skin"],
        ["itching", "Зуд", "body", "skin"],
        ["hives", "Волдыри как от крапивы", "body", "skin"],
        ["dry_skin", "Сухая кожа", "body", "skin"],
        ["acne_hint", "Высыпания на лице", "body", "skin"],
        ["herpes_lip", "Пузырьки на губе", "body", "skin"],
        ["fungus_hint", "Шелушится между пальцами", "body", "skin"],
        ["hair_loss", "Выпадают волосы", "body", "skin"],
        ["white_plaque", "Налёт в горле", "body", "skin"],
        ["eye_red", "Красный глаз", "body", "skin"],
        ["eye_discharge", "Гной из глаза", "body", "skin"],
        ["eye_bump", "Ячмень на веке", "body", "skin"],
        ["eye_dry", "Сухость в глазах", "body", "skin"],
        ["tooth_pain", "Болит зуб", "body", "skin"],
        ["bleed_gums", "Кровоточат дёсны", "body", "skin"],
        ["mucosa_sores", "Язвочки во рту", "body", "skin"],
        ["allergy_hint", "Аллергия на что-то", "body", "skin"],
        ["fatigue", "Слабость", "body", "energy"],
        ["tired_always", "Постоянно устаю", "body", "energy"],
        ["weak_after_night", "Утром разбитость", "body", "energy"],
        ["weight_up", "Вес вырос", "body", "energy"],
        ["weight_down", "Весу стало меньше", "body", "energy"],
        ["thirst", "Постоянная жажда", "body", "energy"],
        ["appetite_gone", "Пропал аппетит", "body", "energy"],
        ["appetite_up", "Ем больше обычного", "body", "energy"],
        ["urinate_kidney", "Мочусь ночью по несколько раз", "body", "energy"],
        ["sugar_hint", "Сладкое тянет", "body", "energy"],
        ["sun_long", "Долго был на солнце", "body", "energy"],
        ["cold_long", "Долго был на холоде", "body", "energy"],
        ["hot_water_drink", "Пью мало воды", "body", "energy"],
        ["pale", "Бледный вид", "body", "energy"],
        ["cold_hands", "Мёрзнут руки и ноги", "body", "energy"],
        ["hair_dry", "Сухие волосы и ногти", "body", "energy"],
        ["heart_slow", "Пульс ниже 60", "body", "energy"],
        ["swollen_face", "Отекло лицо", "body", "energy"],
        ["hot_flashes", "Приливы жара", "body", "energy"],
        ["cold_intolerant", "Мёрзну в тепле", "body", "energy"],
        ["sudden_hunger", "Внезапно голоден", "body", "energy"],
        ["eat_one_time", "Ем один раз в день", "body", "energy"],
        ["stridor_note", "Дышу с трудом по ночам", "body", "energy"],
        ["snore", "Громко храплю", "body", "energy"],
        ["drowsy_day", "Клонит в сон днём", "body", "energy"],
        ["sleep_insomnia", "Плохо засыпаю", "body", "energy"],
        ["wake_early", "Просыпаюсь ночью", "body", "energy"],
        ["period_pain_sym", "Болит перед месячными", "body", "uro"],
        ["period_irregular", "Месячные нерегулярные", "body", "uro"],
        ["pregnancy_possible", "Возможна беременность", "body", "uro"],
        ["burn_skin", "Кожа обожжена", "body", "skin"],
        ["heat_room", "Был в душном помещении", "body", "energy"],
        ["low_mood", "Плохое настроение", "mind", "mood"],
        ["apathy", "Апатия, ничего не хочется", "mind", "mood"],
        ["anhedonia", "Ничего не радует", "mind", "mood"],
        ["emptiness", "Чувство пустоты", "mind", "mood"],
        ["tearful", "Хочется плакать", "mind", "mood"],
        ["hopeless", "Всё кажется безнадёжным", "mind", "mood"],
        ["mood_swings", "Резкие перепады настроения", "mind", "mood"],
        ["irritable", "Раздражительность", "mind", "mood"],
        ["anger_burst", "Вспышки гнева", "mind", "mood"],
        ["alarm_morning", "Плохо утром", "mind", "mood"],
        ["alarm_evening", "Вечером хуже", "mind", "mood"],
        ["energy_wave", "То подъём, то провал", "mind", "mood"],
        ["months_low_mood", "Плохо больше двух недель", "mind", "mood"],
        ["mood_after_loss", "Плохо после потери", "mind", "mood"],
        ["change_adapt", "Плохо после перемен в жизни", "mind", "mood"],
        ["anxiety", "Тревога", "mind", "anx"],
        ["panic_attack", "Панические эпизоды", "mind", "anx"],
        ["fear_const", "Постоянный страх", "mind", "anx"],
        ["fear_social", "Страшно среди людей", "mind", "anx"],
        ["health_fear", "Страх за здоровье", "mind", "anx"],
        ["obsessive", "Навязчивые мысли", "mind", "anx"],
        ["rituals", "Навязчивые действия", "mind", "anx"],
        ["affects_work", "Мешает работать или учиться", "mind", "anx"],
        ["somatic_lot", "Часто болит тело без причины", "mind", "anx"],
        ["fear_alone", "Страшно остаться одному", "mind", "anx"],
        ["attention_down", "Трудно сосредоточиться", "mind", "anx"],
        ["decide_hard", "Трудно решать", "mind", "anx"],
        ["tension_body", "Напряжение в теле", "mind", "anx"],
        ["bad_forecast", "Жду плохого", "mind", "anx"],
        ["burnout", "Выгорание", "mind", "emo"],
        ["putting_off", "Откладываю дела", "mind", "emo"],
        ["lonely", "Одиночество", "mind", "emo"],
        ["withdrawn", "Скрываюсь от людей", "mind", "emo"],
        ["flashbacks", "Вспышки воспоминаний", "mind", "emo"],
        ["nightmares", "Кошмары", "mind", "emo"],
        ["guilt", "Чувство вины", "mind", "emo"],
        ["self_criticism", "Ругаю себя", "mind", "emo"],
        ["help_new", "Нужно начать заново", "mind", "emo"],
        ["overeating", "Заедаю переживания", "mind", "emo"],
        ["stress_crying", "Слёзы без повода", "mind", "emo"],
        ["restrict_eating", "Строго ограничиваю еду", "mind", "emo"],
        ["binge", "Приступы переедания", "mind", "emo"],
        ["body_bad", "Неприязнь к своему телу", "mind", "emo"],
        ["dependence", "Зависимость от чужого мнения", "mind", "emo"],
        ["hobby_lost", "Бросил любимые занятия", "mind", "emo"],
        ["self_harm", "Мысли о самоповреждении", "mind", "emo", 1],
        ["suicidal", "Мысли о суициде", "mind", "emo", 1],
        ["death_wish", "Хочу исчезнуть", "mind", "emo", 1],
        ["alcohol_hint", "Пью алкоголь", "mind", "emo"],
        ["smoking_hint", "Курю или вейп", "mind", "emo"],
        ["gaming_hint", "Игры занимают всё время", "mind", "emo"],
        ["stress_hint", "В жизни много стресса", "mind", "emo"],
        ["load_high", "Постоянные перегрузки", "mind", "emo"],
        ["sleep_bad", "Плохо сплю", "mind", "emo"],
        ["stomach_psy", "Живот болит от волнения", "mind", "emo"],
        ["heart_psy", "Сердце колотится от волнения", "mind", "emo"],
        ["body_stress", "Тело реагирует на стресс", "mind", "emo"],
        ["cravings_missing", "Тянет к спиртному", "mind", "emo"],
        ["nicotine_missing", "Трудно без сигареты", "mind", "emo"],
        ["control_bad", "Не могу бросить привычку", "mind", "emo"],
        ["substance_morning", "Утром надо выпить", "mind", "emo"],
        ["gaming_control", "Не могу остановить игру", "mind", "emo"],
        ["work_everything", "Работа заполнила всё", "mind", "emo"],
        ["achievement_none", "Ничего не радует от работы", "mind", "emo"],
        ["exhausted", "Опустошённость", "mind", "emo"],
        ["fear_court", "Страх чужих ошибок", "mind", "emo"],
        ["people_use", "Использую других", "mind", "emo"],
        ["control_people", "Хочу контролировать близких", "mind", "emo"],
        ["forget_things", "Забываю мелочи", "mind", "emo"],
        ["start_trouble", "Трудно начать дело", "mind", "emo"],
        ["prone_chaos", "Жизнь в хаосе", "mind", "emo"],
        ["appetite_psy_gone", "Аппетит пропал после стресса", "mind", "emo"],
        ["elevated_energy", "Нет потребности в сне", "mind", "emo"],
        ["spend_money", "Трачу больше обычного", "mind", "emo"],
        ["sleep_short", "Сплю 3–4 часа", "mind", "emo"],
        ["interest_new", "Много новых идей", "mind", "emo"],
        ["suicide_plan", "Есть план суицида", "mind", "emo", 1]

        );
    })(window.__H2_SYMPTOM_ROWS);
    var SYM_BY_ID = {};
    var DANGER_IDS = {};
/**
 * ЧАСТЬ 1: каталог симптомов для новой вкладки «Здоровье».
 * Собирается в момент использования (уже внутри IIFE, где есть esc/arrOf/normSearch).
 * Симптом: { id, name, sys: "body"|"mind", group, danger? }
 */
    var SYMPTOMS = [];

    function addSym(id, name, sys, group, danger) {
        if (!SID_RE.test(id)) return;
        if (SYM_BY_ID[id]) return;
        var s = { id: id, name: name, sys: sys, group: group };
        if (danger) s.danger = true;
        SYMPTOMS.push(s);
        SYM_BY_ID[id] = s;
        if (danger) DANGER_IDS[id] = true;
    }

    /* Тело: температура, голова, нервы, дыхание, сердце, живот, туалет, опора, кожа, силы. */
    
    function buildSymptoms() {
        var __rows = window.__H2_SYMPTOM_ROWS || [];
        var i, r;
        for (i = 0; i < __rows.length; i++) {
            r = __rows[i];
            if (!r || !r.length) continue;
            addSym(r[0], r[1], r[2], r[3], r[4]);
        }
addSym("fever", "Температура", "body", "temp");
    addSym("subfebrile", "Температура 37–38", "body", "temp");
    addSym("fever_high", "Температура выше 39", "body", "temp", true);
    addSym("chills", "Озноб", "body", "temp");
    addSym("sweating", "Потливость", "body", "temp");

    addSym("headache", "Болит голова", "body", "head");
    addSym("head_throbbing", "Пульсирующая боль в голове", "body", "head");
    addSym("head_one_side", "Боль с одной стороны головы", "body", "head");
    addSym("head_pressure", "Голова как в тисках", "body", "head");
    addSym("thunder_head", "Внезапная очень сильная боль", "body", "head", true);
    addSym("neck_stiff", "Не согнуть шею", "body", "head", true);
    addSym("vision_blur", "Мутнеет в глазах", "body", "head");
    addSym("light_hurts", "Свет бьёт по глазам", "body", "head");
    addSym("sound_hurts", "Звуки раздражают", "body", "head");

    addSym("dizziness", "Головокружение", "body", "neuro");
    addSym("vertigo_episode", "Всё вращается", "body", "neuro");
    addSym("faint", "Была потеря сознания", "body", "neuro", true);
    addSym("unconscious", "Сознание спутано", "body", "neuro", true);
    addSym("seizure", "Был приступ с судорогами", "body", "neuro", true);
    addSym("face_droop", "Перекос лица", "body", "neuro", true);
    addSym("speech_loss", "Плохо говорит", "body", "neuro", true);
    addSym("weak_side", "Слабость в руке или ноге", "body", "neuro", true);
    addSym("numb_limb", "Онемение рук или ног", "body", "neuro");
    addSym("tingling", "Покалывание в пальцах", "body", "neuro");
    addSym("tremor", "Дрожат руки", "body", "neuro");
    addSym("memory", "Провалы в памяти", "body", "neuro");
    addSym("restless_legs", "Ноги не сидят на месте", "body", "neuro");

    addSym("cough", "Кашель", "body", "resp");
    addSym("cough_dry", "Кашель сухой", "body", "resp");
    addSym("cough_wet", "Кашель с мокротой", "body", "resp");
    addSym("runny_nose", "Насморк", "body", "resp");
    addSym("stuffed_nose", "Не дышу носом", "body", "resp");
    addSym("sneeze", "Чихание", "body", "resp");
    addSym("sore_throat", "Болит горло", "body", "resp");
    addSym("swallow_hard", "Больно глотать", "body", "resp");
    addSym("hoarse", "Голос осип", "body", "resp");
    addSym("dyspnea", "Одышка при нагрузке", "body", "resp");
    addSym("dyspnea_rest", "Одышка в покое", "body", "resp", true);
    addSym("wheezing", "Свист в груди", "body", "resp");
    addSym("chest_tight", "Грудь сжимает", "body", "resp");
    addSym("sinus_pain", "Давит в пазухах", "body", "resp");
    addSym("ear_pain", "Болит ухо", "body", "resp");
    addSym("ear_discharge", "Течёт из уха", "body", "resp");
    addSym("tinnitus", "Шумит в ушах", "body", "resp");
    addSym("face_swelling", "Опухает лицо", "body", "resp");
    addSym("blood_spit", "Кровь в мокроте", "body", "resp", true);
    addSym("loss_taste_smell", "Пропали вкус и запах", "body", "resp");

    addSym("chest_pain", "Боль в груди", "body", "cardio", true);
    addSym("chest_pressure", "Давит за грудиной", "body", "cardio", true);
    addSym("chest_pain_left", "Боль отдаёт в левую руку", "body", "cardio", true);
    addSym("cold_sweat", "Холодный липкий пот", "body", "cardio", true);
    addSym("palpitations", "Сердце колотится", "body", "cardio");
    addSym("fast_pulse", "Пульс частый", "body", "cardio");
    addSym("bp_high", "Давление выше 140/90", "body", "cardio");
    addSym("bp_low", "Давление ниже 100/60", "body", "cardio");
    addSym("swollen_legs", "Отекают ноги", "body", "cardio");
    addSym("face_flush", "Приливы жара", "body", "cardio");

    addSym("nausea", "Тошнота", "body", "gi");
    addSym("vomit", "Рвота", "body", "gi");
    addSym("belly_ache", "Болит живот", "body", "gi");
    addSym("belly_upper", "Боль в верхней части живота", "body", "gi");
    addSym("belly_right", "Боль справа в животе", "body", "gi");
    addSym("belly_right_low", "Боль справа внизу живота", "body", "gi");
    addSym("heartburn", "Изжога", "body", "gi");
    addSym("sour_taste", "Кислый привкус", "body", "gi");
    addSym("belching", "Отрыжка", "body", "gi");
    addSym("diarrhea", "Понос", "body", "gi");
    addSym("constipation", "Запор", "body", "gi");
    addSym("bloating", "Вздутие", "body", "gi");
    addSym("blood_stool", "Кровь в стуле", "body", "gi", true);
    addSym("black_stool", "Чёрный стул", "body", "gi", true);
    addSym("hemorrhoid", "Боль в заднем проходе", "body", "gi");

    addSym("pain_urine", "Боль при мочеиспускании", "body", "uro");
    addSym("freq_urine", "Часто в туалет по-маленькому", "body", "uro");
    addSym("no_urine", "Давно не было мочи", "body", "uro", true);
    addSym("blood_urine", "Кровь в моче", "body", "uro", true);
    addSym("dark_urine", "Тёмная моча", "body", "uro");
    addSym("flank_pain", "Болит бок или поясница", "body", "uro");
    addSym("discharge", "Выделения", "body", "uro");
    addSym("period_pain", "Сильно болит живот при месячных", "body", "uro");
    addSym("period_missed", "Месячные не пришли", "body", "uro");
    addSym("hot_flashes", "Приливы", "body", "uro");

    addSym("back_pain", "Болит спина", "body", "skel");
    addSym("lumbar_pain", "Простреливает поясницу", "body", "skel");
    addSym("neck_pain", "Болит шея", "body", "skel");
    addSym("joint_pain", "Ноют суставы", "body", "skel");
    addSym("joint_swell", "Сустав опух", "body", "skel");
    addSym("joint_hot", "Сустав горячий и красный", "body", "skel");
    addSym("big_toe", "Болит большой палец ноги", "body", "skel");
    addSym("muscle_pain", "Ломота в мышцах", "body", "skel");
    addSym("stiff_bones", "Не разогнуться", "body", "skel");
    addSym("injury", "Была травма", "body", "skel");

    addSym("rash", "Сыпь", "body", "skin");
    addSym("itching", "Чешется", "body", "skin");
    addSym("dry_skin", "Кожа сухая", "body", "skin");
    addSym("hair_loss", "Выпадают волосы", "body", "skin");
    addSym("eye_red", "Красный глаз", "body", "skin");
    addSym("eye_discharge", "Гноится глаз", "body", "skin");
    addSym("eye_lid_bump", "Ячмень на веке", "body", "skin");
    addSym("tooth_pain", "Болит зуб", "body", "skin");
    addSym("gums_blood", "Кровят дёсны", "body", "skin");

    addSym("fatigue", "Быстро устаю", "body", "energy");
    addSym("weakness", "Слабость", "body", "energy");
    addSym("chronic_fatigue", "Усталость не проходит", "body", "energy");
    addSym("thirst", "Сильная жажда", "body", "energy");
    addSym("appetite_lost", "Нет аппетита", "body", "energy");
    addSym("weight_loss", "Похудел без причины", "body", "energy");
    addSym("weight_gain", "Набрал вес без причины", "body", "energy");
    addSym("pale_skin", "Бледная кожа", "body", "energy");
    addSym("cold_hands", "Мёрзнут руки и ноги", "body", "energy");
    addSym("cold_intolerance", "Всё время холодно", "body", "energy");
    addSym("slow_heal", "Долго заживают раны", "body", "energy");
    addSym("sudden_hunger", "Внезапный голод и дрожь", "body", "energy");
    addSym("sweat_night", "Ночью пробивает пот", "body", "energy");

    /* Психика: настроение, тревога, эмоции, сон, еда. */
    addSym("low_mood", "Тоскливо, плохое настроение", "mind", "mood");
    addSym("apathy", "Апатия, ничего не хочется", "mind", "mood");
    addSym("anhedonia", "Ничего не радует", "mind", "mood");
    addSym("no_interest", "Пропал интерес к делам", "mind", "mood");
    addSym("emptiness", "Внутри пусто", "mind", "mood");
    addSym("meaningless", "Всё кажется бессмысленным", "mind", "mood");
    addSym("hopelessness", "Нет надежды, что станет лучше", "mind", "mood");
    addSym("tearful", "Плаксивость", "mind", "mood");
    addSym("mood_swings", "Эмоциональные качели", "mind", "mood");
    addSym("irritability", "Всё раздражает", "mind", "mood");
    addSym("anger", "Вспышки гнева", "mind", "mood");
    addSym("guilt", "Чувство вины", "mind", "mood");
    addSym("shame", "Стыд", "mind", "mood");
    addSym("mood_high", "Небывалое воодушевление", "mind", "mood");

    addSym("anxiety", "Тревога, напряжение", "mind", "anx");
    addSym("panic", "Были приступы паники", "mind", "anx");
    addSym("fear", "Постоянный страх", "mind", "anx");
    addSym("social_fear", "Страшно в компании людей", "mind", "anx");
    addSym("health_anxiety", "Постоянно проверяю здоровье", "mind", "anx");
    addSym("obsessive_thoughts", "Навязчивые мысли", "mind", "anx");
    addSym("rumination", "Кручу мысли по кругу", "mind", "anx");
    addSym("rituals", "Обязательные ритуалы", "mind", "anx");
    addSym("tension", "Тело как натянутая струна", "mind", "anx");

    addSym("concentration", "Не могу сосредоточиться", "mind", "emo");
    addSym("indecision", "Не могу решить простое", "mind", "emo");
    addSym("slow_mind", "Мысли тормозят", "mind", "emo");
    addSym("burnout", "Выгорание", "mind", "emo");
    addSym("procrastination", "Откладываю всё до последнего", "mind", "emo");
    addSym("loneliness", "Одиночество", "mind", "emo");
    addSym("isolation", "Не хочу ни с кем общаться", "mind", "emo");
    addSym("flashbacks", "Возвращаются тяжёлые воспоминания", "mind", "emo");
    addSym("nightmares", "Кошмары", "mind", "emo");
    addSym("cravings", "Тянет к алкоголю, сигаретам или играм", "mind", "emo");

    addSym("insomnia", "Не могу уснуть", "mind", "sleep");
    addSym("early_wake", "Просыпаюсь в 4–5 утра", "mind", "sleep");
    addSym("day_sleepy", "Днём вырубает", "mind", "sleep");
    addSym("snore", "Храплю", "mind", "sleep");
    addSym("night_breath_stop", "Останавливается дыхание во сне", "mind", "sleep");
    addSym("not_rested", "Сплю, но не отдыхаю", "mind", "sleep");

    addSym("binge", "Приступы переедания", "mind", "eat");
    addSym("strict_eating", "Ем очень мало и боюсь набрать", "mind", "eat");
    addSym("body_hate", "Ненавижу своё тело", "mind", "eat");

    /* Особые: само- и суицидальные мысли. Показываются отдельно, с телефонами. */
    addSym("self_harm", "Мысли о самоповреждении", "mind", "emo", true);
    addSym("suicidal", "Не хочу жить", "mind", "emo", true);

    /* Уточняющие признаки, используемые базой состояний. */
    addSym("urticaria", "Волдыри как от крапивы", "body", "skin");
    addSym("herpes_lips", "Пузырьки на губах", "body", "skin");
    addSym("fungus_skin", "Шелушение между пальцами", "body", "skin");
    addSym("eczema_skin", "Зудящие сухие пятна", "body", "skin");
    addSym("confusion", "Спутанное сознание", "body", "neuro", true);

    /* Группы для сетки выбора: порядок как на экране. */
    
    }

var GROUPS = [
        { id: "temp", label: "ТЕМПЕРАТУРА" },
        { id: "head", label: "ГОЛОВА" },
        { id: "neuro", label: "НЕРВЫ" },
        { id: "resp", label: "ДЫХАНИЕ" },
        { id: "cardio", label: "СЕРДЦЕ" },
        { id: "gi", label: "ЖИВОТ" },
        { id: "uro", label: "ТУАЛЕТ" },
        { id: "skel", label: "СПИНА И СУСТАВЫ" },
        { id: "skin", label: "КОЖА И ГЛАЗА" },
        { id: "energy", label: "СИЛЫ" },
        { id: "sleep", label: "СОН" },
        { id: "mood", label: "НАСТРОЕНИЕ" },
        { id: "anx", label: "ТРЕВОГА" },
        { id: "emo", label: "ЭМОЦИИ" },
        { id: "eat", label: "ЕДА" }
    ];
    var GROUP_LABEL = {};
    for (var gi = 0; gi < GROUPS.length; gi++) GROUP_LABEL[GROUPS[gi].id] = GROUPS[gi].label;

    var FLAGS = [
        { id: "start", label: "Сначала почувствовал" },
        { id: "worse", label: "Ухудшилось" },
        { id: "stop", label: "Проходит" }
    ];
    var DURATIONS = [
        { id: "d1", label: "сегодня", mult: 0.7 },
        { id: "d3", label: "2–3 дня", mult: 0.85 },
        { id: "w1", label: "неделя", mult: 1.0 },
        { id: "w4", label: "2–4 недели", mult: 1.25 },
        { id: "m3", label: "больше месяца", mult: 1.4 }
    ];
    var DUR_MULT = {};
    for (var di = 0; di < DURATIONS.length; di++) DUR_MULT[DURATIONS[di].id] = DURATIONS[di].mult;

/**
 * ЧАСТЬ 2: утилиты, состояние, сводка журнала.
 */
    var STATE_VERSION = 1;
    var MAX_RECORDS = 400;
    var MAX_MEMO = 500;
    var MAX_ITEMS = 24;
    var MAX_COACH_TASKS = 60;
    var MAX_COACH_TITLE = 160;
    var MAX_SESSIONS_SHOWN = 40;
    var CHART_WEEKS = 6;
    var CHART_INT = 12;
    var WINDOW_DAYS = 30;
    var RULE_WINDOW_DAYS = 30;
    var MIN_RECORDS = 3;
    var DAY_MS = 86400000;

    var ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
    var SID_RE = /^[a-z][a-z0-9_]{1,40}$/;
    var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

    var SYSTEM = { BODY: "body", MIND: "mind" };
    var ACTION = {
        EMERGENCY: { id: "emergency", label: "СРОЧНО К ВРАЧУ", rank: 3, css: "h2-act-emergency" },
        DOCTOR: { id: "doctor", label: "ЗАПИСАТЬСЯ К ВРАЧУ", rank: 2, css: "h2-act-doctor" },
        HOME: { id: "home", label: "НАБЛЮДАТЬ ДОМА", rank: 1, css: "h2-act-home" }
    };

    function confidenceWord(score) {
        var n = num(score, 0);
        if (n >= 80) return "очень похоже";
        if (n >= 60) return "вероятно";
        if (n >= 40) return "возможно";
        return "есть основания провериться";
    }

    function localEsc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function esc(s) {
        try {
            if (typeof window.escHtml === "function") return window.escHtml(s);
        } catch (e) { /* падать из-за чужого хелпера нельзя */ }
        return localEsc(s);
    }

    function num(v, dflt) {
        var n = typeof v === "number" ? v : parseFloat(String(v == null ? "" : v).replace(",", "."));
        return isFinite(n) ? n : (dflt == null ? 0 : dflt);
    }

    function clamp(n, min, max) {
        n = num(n, min);
        if (n < min) n = min;
        if (n > max) n = max;
        return n;
    }

    function intClamp(v, min, max, dflt) {
        var n = Math.round(num(v, dflt == null ? min : dflt));
        if (!isFinite(n)) n = min;
        if (n < min) n = min;
        if (n > max) n = max;
        return n;
    }

    function txt(s, max) {
        var v = String(s == null ? "" : s).replace(/\s+/g, " ").trim();
        if (max && v.length > max) v = v.slice(0, max);
        return v;
    }

    function arrOf(v) {
        return Array.isArray(v) ? v : [];
    }

    function objOf(v) {
        return v && typeof v === "object" && !Array.isArray(v) ? v : {};
    }

    function normSearch(s) {
        var v = String(s == null ? "" : s).toLowerCase().replace(/ё/g, "е");
        return v.replace(/\s+/g, " ").trim();
    }

    function now() {
        try { return new Date().toISOString(); } catch (e) { return ""; }
    }

    function pad2(n) {
        n = intClamp(n, 0, 99, 0);
        return n < 10 ? "0" + n : String(n);
    }

    function dateKey(d) {
        return d.getFullYear() + "-" + pad2(d.getMonth() + 1) + "-" + pad2(d.getDate());
    }

    function dayNum(dateStr) {
        if (!DATE_RE.test(String(dateStr || ""))) return null;
        var p = String(dateStr).split("-");
        var t = Date.UTC(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
        return isFinite(t) ? Math.floor(t / DAY_MS) : null;
    }

    function addDays(dateStr, n) {
        var dn = dayNum(dateStr);
        if (dn === null) return dateStr;
        var d = new Date((dn + num(n, 0)) * DAY_MS);
        return dateKey(d);
    }

    function daysBetween(a, b) {
        var x = dayNum(a), y = dayNum(b);
        if (x === null || y === null) return 0;
        return x - y;
    }

    function todayStr() {
        try { return dateKey(new Date()); } catch (e) { return "1970-01-01"; }
    }

    var MONTHS_RU = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

    function fmtDay(dateStr) {
        var p = String(dateStr || "").split("-");
        if (p.length !== 3) return String(dateStr || "");
        var m = intClamp(parseInt(p[1], 10), 1, 12, 1);
        return parseInt(p[2], 10) + " " + MONTHS_RU[m - 1];
    }

    function pluralRu(n, one, few, many) {
        var v = Math.abs(Math.round(num(n, 0)));
        var m10 = v % 10, m100 = v % 100;
        if (m100 >= 11 && m100 <= 14) return many;
        if (m10 === 1) return one;
        if (m10 >= 2 && m10 <= 4) return few;
        return many;
    }

    function symName(sid) {
        var ids = String(sid || "");
        if (SYM_BY_ID[ids]) return SYM_BY_ID[ids].name;
        if (KB_SYMPTOM_BY_ID[ids]) return KB_SYMPTOM_BY_ID[ids].name;
        return ids;
    }

    function isDangerSym(sid) {
        return !!DANGER_IDS[String(sid || "")];
    }

    /* =================================================================
       МОСТ К КАЛОРИЯМ: вода — общая запись state.modules.calories.water
       =================================================================
       Раньше «вода» жила в двух местах: стаканчики здоровья писали в
       modules.health2.profile.water, а блок питания — в
       modules.calories.water. Человек добавлял стакан в «Здоровье», а в
       калориях было пусто. Теперь канонический источник — calories.water
       ([{d, ml}]), а старый health2.profile.water остаётся запасным для
       уже записанных данных. Модули не связаны жёстко: если CaloriesModule
       не загрузился, здоровье честно работает со своим полем.
       ================================================================= */
    var GLASS_ML = 250;          /* объём одного стакана, мл */
    var GLASS_GOAL = 8;          /* норма стаканов в день */

    /* Модуль калорий может загрузиться позже (порядок APP_MODULES) — тогда
       догоняем его и перерисовываем ДАННЫЕ, иначе плитка останется «—». */
    var CAL_WAIT = 0;

    function catchCalories() {
        var m = caloriesMod();
        if (!m || typeof m.waterOf !== "function") return false;
        CAL_WAIT = 0;
        try { h2GoTab(h2GetSubtab()); } catch (eTab) { /* не критично */ }
        DOM.lastHtml = "";
        try { render(); } catch (eRender) { /* покажем при следующем входе */ }
        return true;
    }

    /* Модуль калорий шлёт событие при каждом изменении воды — плитка и
       карточка ДАННЫХ перерисовываются без ручного обновления. */
    function onWaterEvent() {
        DOM.lastHtml = "";
        try { render(); } catch (eRender) { /* покажем при следующем входе */ }
    }

    function watchCalories() {
        if (typeof window === "undefined") return false;
        try {
            if (typeof document === "object" && document && typeof document.addEventListener === "function") {
                document.addEventListener("calories:ready", catchCalories, false);
                document.addEventListener("calories:water", onWaterEvent, false);
            }
        } catch (eList) { /* ниже — опрос */ }
        var tries = 0;
        CAL_WAIT = setInterval(function () {
            tries++;
            if (catchCalories() || tries > 40) {
                try { clearInterval(CAL_WAIT); } catch (eClear) { /* всё равно не ждём */ }
                CAL_WAIT = 0;
            }
        }, 250);
        return true;
    }

    function caloriesMod() {
        try {
            var m = window.CaloriesModule;
            if (m && typeof m === "object") return m;
        } catch (e) { /* модуля нет — работаем своим полем */ }
        return null;
    }

    function waterRoot() {
        var root = objOf(readRoot());
        if (!root) return null;
        var mods = objOf(root.modules);
        if (!mods || typeof root.modules !== "object" || Array.isArray(root.modules)) {
            mods = {};
            root.modules = mods;
        }
        return root;
    }

    /* Сколько стаканов выпито СЕГОДНЯ. Канонически — из calorie-модуля
       (waterOf), если он умеет; фолбэк — старый health2.profile.water. */
    function waterGlasses(root, legacyCount) {
        var m = caloriesMod();
        if (m && typeof m.waterOf === "function") {
            try {
                var ml = num(m.waterOf(todayStr()), null);
                if (ml !== null && isFinite(ml)) return Math.max(0, Math.round(ml / GLASS_ML));
            } catch (e) { /* ниже — запасной путь */ }
        }
        return Math.max(0, Math.round(num(legacyCount, 0)));
    }

    /* Меняем воду на delta стаканов. Пишем в ТОТ источник, откуда читаем,
       иначе счётчик будет «прыгать» между двумя хранилищами. */
    function bumpWater(delta) {
        var root = waterRoot();
        if (!root) return 0;
        var d2 = num(delta, 0);
        var m = caloriesMod();
        if (m && typeof m.waterOf === "function" && typeof m._addWater === "function") {
            var now = num(m.waterOf(todayStr()), 0);
            var next = Math.max(0, now + d2 * GLASS_ML);
            if (next === now) return Math.round(now / GLASS_ML);
            try {
                m._addWater(todayStr(), next - now);
                return Math.round(next / GLASS_ML);
            } catch (e) { /* запись не удалась — уходим в старое поле */ }
        }
        var mod = objOf(root.modules);
        var hm = objOf(mod.health2);
        var p = todayProfile(root);
        p.water = Math.max(0, Math.min(30, Math.round(p.water + d2)));
        p.waterDate = todayStr();
        hm.profile = p;
        hm.ver = STATE_VERSION;
        mod.health2 = hm;
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e3) {}
        try { onWaterEvent(); } catch (e4) { /* покажем при следующем входе */ }
        return p.water;
    }

    /* Значения плитки калорий: «съедено из нормы». Одна функция на два места
       (плитка в ДАННЫХ и отдельная карточка ниже), чтобы цифры не разошлись. */
    function caloriesVals() {
        var m = caloriesMod();
        var kcal = null, norm = null;
        try {
            if (m && typeof m.daySum === "function") {
                var sum = m.daySum(todayStr());
                if (sum && typeof sum.kcal === "number" && isFinite(sum.kcal)) kcal = sum.kcal;
            }
            if (m && typeof m.goalOf === "function") {
                var g = m.goalOf(null);
                if (g && typeof g.kcal === "number" && g.kcal > 0) norm = g.kcal;
            }
        } catch (e) { /* ниже покажем прочерк */ }
        if (kcal === null) return { val: "—", sub: "нет данных по питанию", kcal: null, norm: norm };
        var val = Math.round(kcal) + " ккал";
        var sub;
        if (norm) {
            var rest = norm - kcal;
            sub = "из " + Math.round(norm) + (rest >= 0
                ? " · осталось " + Math.round(rest)
                : " · перебор " + Math.round(-rest));
        } else {
            sub = "норма: заполните профиль";
        }
        return { val: val, sub: sub, kcal: kcal, norm: norm };
    }

    /* Плитка калорий: норма и съеденное берутся из CaloriesModule (там
       профиль человека и весь дневник), своих расчётов не дублируем. */
    function caloriesCardHtml() {
        var v = caloriesVals();
        var m = caloriesMod();
        var hasModule = !!(m && typeof m.render === "function");
        var h = [];
        h.push('<div class="h2-card" data-hd-card="calories">');
        h.push('<div class="h2-head"><span class="h2-title">ДНЕВНИК ПИТАНИЯ</span><span class="h2-sub">' +
            (v.norm ? "НОРМА " + Math.round(v.norm) + " ККАЛ" : "ПИТАНИЕ") + '</span></div>');
        /* Живой дневник питания приезжает сюда сам: calories.js ищет
           #calories-panel и вставляет его в этот слот (data-cal-host). */
        h.push('<div class="cal cal-in-health" data-cal-host="1"></div>');
        h.push('<div class="h2-note">' + (hasModule
            ? 'Дневник питания, фото и оценка порций — прямо здесь. Норма считается по твоему профилю.'
            : 'Дневник питания не загрузился — обнови страницу. Данные здоровья целы.') + '</div>');
        if (!hasModule) {
            h.push('<div class="h2-row" style="margin-top:8px;"><button type="button" class="h2-btn h2-btn-ghost g" data-act="reload">ОБНОВИТЬ</button></div>');
        }
        h.push('</div>');
        return h.join("");
    }

    function readRoot() {
        try { return window.state; } catch (e) { return null; }
    }

    function makeId(prefix) {
        var p = String(prefix || "x").replace(/[^A-Za-z0-9_-]/g, "");
        if (!p) p = "x";
        var t = Date.now() % 100000000;
        var r = Math.floor(Math.random() * 1679616).toString(36);
        return (p + t.toString(36) + r).slice(0, 40);
    }

    function normItem(raw) {
        var o = objOf(raw);
        var sid = String(o.sid || "");
        if (!SID_RE.test(sid) || !SYM_BY_ID[sid]) return null;
        var it = {
            sid: sid,
            level: intClamp(o.level, 1, 5, 3),
            duration: DUR_MULT[o.duration] ? o.duration : "d1",
            flag: ""
        };
        if (o.flag === "start" || o.flag === "worse" || o.flag === "stop") it.flag = o.flag;
        return it;
    }

    function normRecord(raw) {
        var o = objOf(raw);
        var date = String(o.date || "");
        if (!DATE_RE.test(date)) return null;
        var items = [], src = arrOf(o.items), i;
        for (i = 0; i < src.length && items.length < MAX_ITEMS; i++) {
            var it = normItem(src[i]);
            if (it) items.push(it);
        }
        if (!items.length) return null;
        var id = String(o.id || "");
        if (!ID_RE.test(id)) id = makeId("s");
        var tmp = null;
        if (o.temp != null && o.temp !== "") {
            var t = num(o.temp, null);
            if (t !== null && t >= 30 && t <= 45) tmp = Math.round(t * 10) / 10;
        }
        return {
            id: id,
            date: date,
            items: items,
            memo: txt(o.memo, MAX_MEMO),
            temp: tmp,
            at: String(o.at || now())
        };
    }

    function normCoachTask(raw) {
        var o = objOf(raw);
        var title = txt(o.title, MAX_COACH_TITLE);
        if (!title) return null;
        var id = String(o.id || "");
        if (!ID_RE.test(id)) id = makeId("c");
        var rule = String(o.rule || "");
        if (!ID_RE.test(rule)) rule = "";
        var date = String(o.date || "");
        if (!DATE_RE.test(date)) date = todayStr();
        return { id: id, title: title, date: date, rule: rule, done: o.done === true, at: String(o.at || now()) };
    }

    var MAX_POINTS = 400;

    function freshProfile() {
        return { sex: "", age: "", height: "", weight: "", temp: "", water: 0, steps: 0, waterDate: "", stepsDate: "" };
    }

    function normProfile(p) {
        var o = objOf(p), outP = freshProfile(), t;
        if (o.sex === "m" || o.sex === "f") outP.sex = o.sex;
        t = num(o.age, null);
        outP.age = t === null || t < 1 || t > 120 ? "" : String(Math.round(t));
        t = num(o.height, null);
        outP.height = t === null || t < 50 || t > 260 ? "" : String(Math.round(t));
        t = num(o.weight, null);
        outP.weight = t === null || t < 20 || t > 350 ? "" : String(Math.round(t * 10) / 10);
        t = num(o.temp, null);
        outP.temp = t === null || t < 30 || t > 45 ? "" : String(Math.round(t * 10) / 10);
        outP.water = Math.round(num(o.water, 0));
        if (outP.water < 0) outP.water = 0;
        if (outP.water > 30) outP.water = 30;
        outP.steps = Math.round(num(o.steps, 0));
        if (outP.steps < 0) outP.steps = 0;
        if (outP.steps > 100000) outP.steps = 100000;
        outP.waterDate = DATE_RE.test(String(o.waterDate || "")) ? String(o.waterDate) : "";
        outP.stepsDate = DATE_RE.test(String(o.stepsDate || "")) ? String(o.stepsDate) : "";
        return outP;
    }

    function normModule() {
        return { ver: STATE_VERSION, profile: freshProfile(), uiTab: "DATA" };
    }

    function getModuleState() {
        var root = h2ReadStateRoot(), mod, m;
        if (!root) return normModule();
        mod = objOf(root.modules);
        if (!mod) {
            mod = {};
            root.modules = mod;
        }
        m = normModule();
        if (objOf(mod.health2)) {
            m.profile = normProfile(mod.health2.profile);
            m.uiTab = h2TabNormalize(mod.health2.uiTab) || m.uiTab;
        }
        return m;
    }

    function saveModuleState(patch) {
        var root = h2ReadStateRoot(), mod, m, k;
        m = getModuleState();
        if (patch && typeof patch === "object") {
            for (k in patch) if (Object.prototype.hasOwnProperty.call(patch, k)) m[k] = patch[k];
        }
        m.ver = STATE_VERSION;
        m.profile = normProfile(m.profile);
        if (!root) return m;
        mod = objOf(root.modules);
        if (!mod) {
            mod = {};
            root.modules = mod;
        }
        mod.health2 = m;
        return m;
    }

    function todayProfile(root) {
        var mod = objOf(objOf(root).modules);
        var p = normProfile(objOf(mod) && objOf(mod.health2) ? objOf(mod.health2).profile : null);
        var tk = todayStr();
        if (p.waterDate !== tk) {
            p.water = 0;
            p.waterDate = tk;
        }
        if (p.stepsDate !== tk) {
            p.steps = 0;
            p.stepsDate = tk;
        }
        return p;
    }

    function normalizeState(v) {
        var out = { v: STATE_VERSION, symptoms: [], exams: [], coachTasks: [], firstSeen: "" };
        if (!v || typeof v !== "object" || Array.isArray(v)) return out;
        var recs = arrOf(v.symptoms), i;
        for (i = 0; i < recs.length && out.symptoms.length < MAX_RECORDS; i++) {
            var r = normRecord(recs[i]);
            if (r) out.symptoms.push(r);
        }
        out.symptoms.sort(function (a, b) {
            if (a.date === b.date) return String(b.at).localeCompare(String(a.at));
            return String(b.date).localeCompare(String(a.date));
        });
        var exams = arrOf(v.exams);
        for (i = 0; i < exams.length && out.exams.length < QUIZ_MAX_EXAMS; i++) {
            var ex = normExam(exams[i]);
            if (ex) out.exams.push(ex);
        }
        out.exams.sort(function (a, b) {
            if (a.date === b.date) return String(b.at).localeCompare(String(a.at));
            return String(b.date).localeCompare(String(a.date));
        });
        var tasks = arrOf(v.coachTasks);
        for (i = 0; i < tasks.length && out.coachTasks.length < MAX_COACH_TASKS; i++) {
            var t = normCoachTask(tasks[i]);
            if (t) out.coachTasks.push(t);
        }
        var fs = String(v.firstSeen || "");
        if (DATE_RE.test(fs)) out.firstSeen = fs;
        else if (out.symptoms.length) out.firstSeen = out.symptoms[out.symptoms.length - 1].date;
        return out;
    }

    function getState() {
        var root = readRoot();
        if (!root || typeof root !== "object") return normalizeState(null);
        var mods = objOf(root.modules);
        return normalizeState(mods.health2);
    }

    function saveState(st) {
        try {
            var root = readRoot();
            if (root && typeof root === "object") {
                root.modules = objOf(root.modules);
                root.modules.health2 = st;
            }
            if (typeof window.saveState === "function") { window.saveState(); return true; }
        } catch (e) { /* ниже пробуем локально */ }
        return saveStateLocal(st);
    }

    function saveStateLocal(st) {
        try {
            var root = readRoot();
            var data = root && typeof root === "object" ? root : { modules: {} };
            data.modules = objOf(data.modules);
            data.modules.health2 = st;
            if (typeof window.localStorage === "object" && window.localStorage && typeof window.localStorage.setItem === "function") {
                window.localStorage.setItem("axiom_state", JSON.stringify(data));
                window.localStorage.setItem("\u0000SYNAPSE_STATE\u0000", JSON.stringify(data));
                return true;
            }
        } catch (e) { /* сохранять некуда — не ломаем экран */ }
        return false;
    }

    function commit(st) {
        var saved = normalizeState({
            symptoms: st.symptoms, exams: st.exams,
            coachTasks: st.coachTasks, firstSeen: st.firstSeen
        });
        /* Профиль, выбранная подвкладка и прочие поля модуля не входят
           в состояние журнала — переносим их как есть, иначе сохранение
           осмотра или записи затирало бы вес, рост и вкладку. */
        try {
            var root = readRoot();
            var mod = objOf(objOf(root).modules);
            var prev = objOf(mod.health2), k;
            for (k in prev) {
                if (!Object.prototype.hasOwnProperty.call(prev, k)) continue;
                if (k === "symptoms" || k === "exams" || k === "coachTasks" || k === "firstSeen" || k === "v") continue;
                if (!Object.prototype.hasOwnProperty.call(saved, k)) saved[k] = prev[k];
            }
        } catch (e) { /* без сохранения лишних полей тоже работает */ }
        saveState(saved);
        return saved;
    }

    function windowFrom(records, days) {
        var d = intClamp(days, 1, 3650, WINDOW_DAYS);
        var edge = parseInt(String(todayStr()).replace(/-/g, ""), 10);
        var from = addDays(todayStr(), -(d - 1));
        var out = [], i;
        for (i = 0; i < records.length; i++) {
            if (daysBetween(todayStr(), records[i].date) >= 0 && daysBetween(todayStr(), records[i].date) < d) out.push(records[i]);
        }
        return out;
    }

    function buildSummary(records) {
        var scope = windowFrom(records, WINDOW_DAYS);
        var map = {}, order = [], i, j;
        for (i = 0; i < scope.length; i++) {
            var r = scope[i];
            for (j = 0; j < r.items.length; j++) {
                var it = r.items[j];
                if (!map[it.sid]) {
                    map[it.sid] = { sid: it.sid, days: 0, maxLevel: 0, sumLevel: 0, avgLevel: 0, firstDate: r.date, lastDate: r.date, dates: {} };
                    order.push(it.sid);
                }
                var e = map[it.sid];
                if (!e.dates[r.date]) { e.dates[r.date] = 1; e.days++; }
                if (it.level > e.maxLevel) e.maxLevel = it.level;
                if (it.level > (e.levelOn && e.levelOn[r.date] ? e.levelOn[r.date] : 0)) {
                    e.levelOn = e.levelOn || {};
                    e.levelOn[r.date] = it.level;
                }
                if (r.date < e.firstDate) e.firstDate = r.date;
                if (r.date > e.lastDate) e.lastDate = r.date;
            }
        }
        var list = [];
        for (i = 0; i < order.length; i++) {
            var it2 = map[order[i]], sum = 0, key;
            for (key in it2.levelOn) if (Object.prototype.hasOwnProperty.call(it2.levelOn, key)) sum += it2.levelOn[key];
            it2.sumLevel = sum;
            it2.avgLevel = it2.days ? Math.round((sum / it2.days) * 10) / 10 : 0;
            delete it2.levelOn;
            list.push(it2);
        }
        list.sort(function (a, b) {
            if (b.days !== a.days) return b.days - a.days;
            return b.sumLevel - a.sumLevel;
        });
        var repeated = [];
        for (i = 0; i < list.length; i++) if (list[i].days >= 3) repeated.push(list[i]);
        return {
            days: WINDOW_DAYS,
            records: scope.length,
            totalRecords: records.length,
            symptoms: list,
            repeated: repeated
        };
    }

    function maxConsecutiveDays(records, matchFn) {
        var days = {}, i, j;
        for (i = 0; i < records.length; i++) {
            var r = records[i], hit = false;
            for (j = 0; j < r.items.length; j++) if (matchFn(r.items[j].sid, r)) { hit = true; break; }
            if (hit) days[r.date] = 1;
        }
        var best = 0, cur = 0, k;
        for (k = 0; k < 400; k++) {
            var d = addDays(todayStr(), -k);
            if (days[d]) { cur++; if (cur > best) best = cur; }
            else { if (cur > 0 && k > 0) break; cur = 0; }
        }
        return best;
    }

    function lastNDates(n) {
        var out = [];
        for (var k = 0; k < intClamp(n, 1, 60, 7); k++) out.push(addDays(todayStr(), -k));
        return out;
    }

    function weeklyCounts(records) {
        var out = [], w;
        for (w = CHART_WEEKS - 1; w >= 0; w--) {
            var from = -(w * 7 + 6), to = -(w * 7);
            var cnt = 0;
            for (var i = 0; i < records.length; i++) {
                var diff = daysBetween(todayStr(), records[i].date);
                if (diff >= from && diff <= to) cnt++;
            }
            out.push({ label: w === 0 ? "тек" : "-" + w + "н", count: cnt });
        }
        return out;
    }

/**
 * ЧАСТЬ 3: правила анализа журнала (RULES) и справочник врачей.
 * Правило: { id, sys, title, core, extra, doctor, minDays, minScore, steps, note, danger?, forceEmergency? }
 */
    var RULES = [];

    function addRule(core, extra, doctor, minDays, minScore, steps, note) {
        RULES.push({ id: core[0], sys: "body", title: core[1], core: core.slice(2), extra: extra, doctor: doctor, minDays: minDays, minScore: minScore, steps: steps, note: note || "" });
    }

    addRule(["orrvi", "Похоже на ОРВИ", "fever", "cough", "runny_nose", "sore_throat"], ["headache", "fatigue", "chills"], "терапевт", 1, 30,
        ["Пейте тёплое — воду, морс, чай", "Сбивайте температуру только выше 38,5 и если она плохо переносится", "Отдых и сон важнее таблеток", "Если через 3–5 дней не лучше — к врачу"],
        "Простуда — это вирус: антибиотики без врача не нужны.");
    addRule(["gastritis", "Похоже на гастрит", "heartburn", "belly_upper", "nausea"], ["sour_taste", "belching", "appetite_lost"], "гастроэнтеролог", 7, 28,
        ["Ешьте чаще, но меньшими порциями", "Уберите острое, жирное, кислое и алкоголь", "Не ложитесь сразу после еды", "Если боль держится больше двух недель — к гастроэнтерологу"],
        "Антациды без назначения врача — только коротким курсом.");
    addRule(["ibs", "Похоже на раздражённый кишечник", "belly_ache", "bloating", "diarrhea"], ["constipation", "anxiety", "tension"], "гастроэнтеролог", 14, 26,
        ["Пищевой дневник: что и когда ели", "Регулярный приём пищи в одно время", "Спокойные прогулки после еды", "К врачу, если в стуле кровь или вес падает"],
        "СРК часто связан со стрессом, а не с язвой.");
    addRule(["migraine", "Похоже на мигрень", "headache", "head_one_side", "head_throbbing"], ["light_hurts", "nausea", "sound_hurts"], "невролог", 5, 30,
        ["Тёмная тихая комната", "Вода и холод на лоб", "Записывайте, что было перед приступом", "К неврологу, если приступы чаще 4 раз в месяц"],
        "Обезболивающее принимают в первые 30 минут приступа.");
    addRule(["tension_headache", "Похоже на головную боль напряжения", "headache", "head_pressure", "tension"], ["neck_pain", "vision_blur", "irritable"], "терапевт", 5, 22,
        ["Перерыв у экрана каждые 40 минут", "Разминка шеи и плеч", "Вода и сон по расписанию", "Если боль усиливается от врача-невролога"],
        "При такой боли важно двигаться, а не лежать весь день.");
    addRule(["vertigo", "Похоже на головокружение от вестибулярного расстройства", "dizziness", "vertigo_episode"], ["nausea", "tinnitus", "ear_pain"], "невролог", 2, 20,
        ["Не вставайте резко, держитесь за опору", "Вода и еда понемногу", "Не ездите за рулём во время эпизода", "К неврологу или ЛОРу, если повторяется"],
        "При головокружении с речью или слабостью — сразу 112.");
    addRule(["anemia", "Похоже на малокровие", "fatigue", "pale_skin", "dizziness"], ["cold_hands", "hair_loss", "chronic_fatigue", "bp_low"], "терапевт", 14, 24,
        ["Сдать кровь на гемоглобин и ферритин", "В рацион: мясо, печень, гречка, зелень", "Не пейте чай сразу после еды", "К терапевту за анализом"],
        "Малокровие нельзя лечить одним железом без анализа.");
    addRule(["hypothyroid", "Похоже на снижение щитовидки", "fatigue", "cold_intolerance", "weight_gain"], ["hair_loss", "dry_skin", "slow_mind", "not_rested"], "эндокринолог", 21, 22,
        ["Сдать ТТГ и Т4 свободный", "Не начинать гормоны без врача", "Записывайте сон и вес", "К эндокринологу"],
        "Анализ крови делают утром натощак.");
    addRule(["hyperthyroid", "Похоже на повышенную щитовидку", "palpitations", "weight_loss", "irritability"], ["sweating", "pulse_fast", "anxiety", "sudden_hunger"], "эндокринолог", 14, 22,
        ["Сдать ТТГ и Т4", "Убрать кофеин", "Записывать пульс", "К эндокринологу, если пульс выше 100 в покое"],
        "Не откладывайте: высокая щитовидка истощает сердце.");
    addRule(["diabetes", "Похоже на повышенный сахар", "thirst", "fatigue", "freq_urine"], ["weight_loss", "slow_heal", "vision_blur"], "эндокринолог", 7, 24,
        ["Сдать глюкозу натощак и HbA1c", "Убрать сладкие напитки", "Больше воды", "Если тошнит и дышите часто — 112"],
        "Жажда и частое мочеиспускание — повод для анализа уже через неделю.");
    addRule(["uti", "Похоже на инфекцию мочевых путей", "pain_urine", "freq_urine"], ["belly_ache", "dark_urine", "chills", "blood_urine"], "уролог", 1, 24,
        ["Сдать общий анализ мочи и посев", "Пить больше воды", "Не терпеть, ходить сразу", "Если температура выше 38 — срочно к врачу"],
        "Боль в боку с температурой — это уже про почки.");
    addRule(["hypertension", "Похоже на повышенное давление", "bp_high", "headache"], ["tinnitus", "vision_blur", "face_flush", "palpitations"], "кардиолог", 3, 20,
        ["Мерить давление утром и вечером, записывать", "Убрать солёное и кофеин", "Прогулки 30 минут в день", "К терапевту с дневником давления"],
        "Плохо переносите давление — сбивайте только по назначению врача.");
    addRule(["arrhythmia", "Похоже на перебои в сердце", "palpitations", "fast_pulse"], ["chest_tight", "anxiety", "weakness"], "кардиолог", 1, 18,
        ["Сядьте, дышите спокойно", "Запишите пульс и время эпизода", "Убрать энергетики и кофе", "Если пульс неровный и с болью — 112"],
        "Ощущение перебоев само по себе не опасно, но проверить надо.");
    addRule(["allergy", "Похоже на аллергию", "rash", "itching", "sneeze"], ["runny_nose", "eye_red", "face_swelling"], "аллерголог", 0, 22,
        ["Убрать возможный аллерген: еда, пыль, лекарства", "Прохладный душ и антигистаминное без рецепта по инструкции", "Запишите, когда началось", "Отек лица или губ — 112"],
        "Аллергия может повторяться сезонно.");
    addRule(["dermatitis", "Похоже на воспаление кожи", "rash", "itching", "dry_skin"], ["itching", "dry_skin"], "дерматолог", 2, 20,
        ["Не чесать, не тереть мочалкой", "Увлажняющий крем без отдушек", "Мягкое мыло, тёплый (не горячий) душ", "К дерматологу, если пятна растут"],
        "Не заклеивайте сыпь пластырем.");
    addRule(["back_strain", "Похоже на мышечную боль в спине", "back_pain", "lumbar_pain"], ["stiff_bones", "muscle_pain", "injury"], "невролог", 0, 18,
        ["Двигайтесь, но без нагрузки и резких поворотов", "Тёплый душ", "Обезболивающая мазь — без рецепта", "Слабость в ноге или мокрый «седло» — 112"],
        "Кровать не лечит: привычный режим помогает быстрее.");

    function addMindRule(core, extra, doctor, minDays, minScore, steps, note) {
        RULES.push({ id: core[0], sys: "mind", title: core[1], core: core.slice(2), extra: extra, doctor: doctor, minDays: minDays, minScore: minScore, steps: steps, note: note || "" });
    }

    addMindRule(["depression", "Похоже на депрессивное состояние", "low_mood", "anhedonia", "emptiness"], ["apathy", "guilt", "forget_things", "tearful"], "психотерапевт", 14, 30,
        ["Напишите, что было интересно раньше, и верните одно маленькое дело", "Сон и еда по расписанию", "Одна прогулка в день", "К психотерапевту — это лечится"],
        "Это не лень и не характер: при депрессии нужна помощь, а не наказание себя.");
    addMindRule(["panic_disorder", "Похоже на панические эпизоды", "panic", "fear"], ["anxiety", "tension", "palpitations", "dizziness"], "психотерапевт", 3, 26,
        ["Медленный вдох 4 секунды — выдох 6 секунд", "Скажите вслух, что это пройдёт", "Записывайте, где и когда случилось", "К психотерапевту или психиатру"],
        "Паническая атака не опасна, но лечится лучше при поддержке.");
    addMindRule(["gad", "Похоже на постоянную тревогу", "anxiety", "tension"], ["rumination", "concentration", "not_rested", "irritability"], "психотерапевт", 14, 26,
        ["Техника 5-4-3-2-1: назовите 5 вещей вокруг", "Дыхание 4-6 перед сном", "Ограничьте чтение плохих новостей", "К психотерапевту"],
        "Тревога — реальное состояние, её лечат.");
    addMindRule(["ocd", "Похоже на навязчивые мысли и ритуалы", "obsessive_thoughts", "rituals"], ["rumination", "anxiety", "concentration"], "психиатр", 7, 24,
        ["Записывайте ритуал и что было перед ним", "Не отменять ритуалы резко", "Одна прогулка без телефона", "К психиатру за план лечения"],
        "Навязчивости не говорят о вас плохо.");
    addMindRule(["burnout", "Похоже на выгорание", "burnout", "chronic_fatigue", "concentration"], ["irritability", "no_interest", "not_rested"], "психолог", 21, 24,
        ["Один выходной без работы и экрана", "Меньше задач на неделю, чем обычно", "Сон 8 часов", "К психологу при затяжном выгорании"],
        "Отдых не лечит перегруз, если вы не уменьшите нагрузку.");
    addMindRule(["ocd", "Похоже на сон с тревогой", "insomnia", "anxiety"], ["rumination", "not_rested", "irritability"], "сомнолог", 7, 24,
        ["Подъём в одно и то же время", "Экран за час до сна", "Не лежать в кровати если не спится — встаньте", "К сомнологу, если месяц без сна"],
        "Мелатонин — только по совету врача.");
    addMindRule(["social_anxiety", "Похоже на социальную тревогу", "social_fear", "anxiety"], ["isolation", "fear", "tension"], "психотерапевт", 21, 22,
        ["Начните с короткого общения — 5 минут, без цели быть удобным", "Подготовьте одну простую тему", "Запишите, что случилось реально, а не в голове", "К психотерапевту"],
        "Страх оценки — тренируемый навык.");
    addMindRule(["self_harm_rule", "Внимание: есть мысли о самоповреждении", "self_harm", "suicidal"], ["hopelessness", "emptiness", "guilt"], "психиатр", 0, 10,
        ["Позвоните на 8-800-2000-122 или 112", "Не оставайтесь один на один", "Уберите то, чем можно навредить себе", "К психологу или психиатру как можно скорее"],
        "Это не слабость — рядом есть люди, которые помогут.");
    addRule(["otitis", "Похоже на воспаление уха", "ear_pain", "headache"], ["fever", "ear_noise", "subfebrile"], "лор", 1, 20,
        ["Не ковыряйте в ухе", "Держите ухо в тепле", "Боль снимайте безрецептурным средством по инструкции", "К ЛОРу, если не проходит за 2–3 дня"],
        "Капли в ухо — только после осмотра: при повреждении перепонки они вредят.");
    addRule(["sinusitis", "Похоже на синусит", "sinus_pain", "stuffed_nose"], ["headache", "runny_nose", "fever", "halo_around"], "лор", 3, 24,
        ["Солевой раствор в нос", "Увлажните воздух в комнате", "Спите с приподнятой головой", "К ЛОРу, если боль держится больше недели"],
        "Не промывайте нос под давлением.");
    addRule(["angina", "Похоже на ангину", "sore_throat", "swallow_hard", "fever"], ["white_plaque", "chills", "headache"], "лор", 1, 26,
        ["Покажите горло врачу — нужен осмотр", "Тёплое питьё мелкими глотками", "Оскорбительное тёплое молоко помогает больше холодного", "Если не глотается вода — к врачу сегодня"],
        "Ангину нельзя лечить только полосканием: нужен осмотр.");
    addRule(["laryngitis", "Похоже на ларингит", "hoarse", "sore_throat"], ["cough_dry", "cough", "subfebrile"], "лор", 2, 18,
        ["Молчите голосом хотя бы сутки", "Тёплое питьё, не горячее", "Увлажните воздух", "К врачу, если голос не возвращается больше двух недель"],
        "Шёпот нагружает связки сильнее обычного разговора.");
    addRule(["pharyngitis", "Похоже на фарингит", "sore_throat"], ["subfebrile", "cough_dry", "runny_nose", "swallow_hard"], "терапевт", 1, 16,
        ["Пейте тёплое", "Полощите горло тёплым солевым раствором", "Избегайте острого и горячего", "К врачу, если температура выше 38 держится 3 дня"],
        "Чаще всего это вирус, и антибиотик не нужен.");
    addRule(["rhinitis", "Похоже на насморк", "runny_nose", "stuffed_nose"], ["sneeze", "headache", "allergy_hint"], "терапевт", 1, 14,
        ["Солевой раствор в нос", "Много тёплого питья", "Проветривайте комнату", "Если заложенность держится больше 10 дней — к врачу"],
        "Капли с сосудосуживающим — не дольше 5 дней.");
    addRule(["bronchitis", "Похоже на бронхит", "cough_wet", "cough"], ["subfebrile", "chest_tight", "wheeze", "fatigue"], "терапевт", 3, 22,
        ["Пейте больше воды — мокрота отходит легче", "Увлажните воздух", "Избегайте дыма, в том числе пассивного", "Если кашель с кровью — к врачу сразу"],
        "Кашель с мокротой не лечат подавляющими средствами без врача.");
    addRule(["pneumonia", "Похоже на воспаление лёгких", "cough_wet", "fever", "dyspnea"], ["chest_pain", "chills", "weak_side", "fatigue"], "терапевт", 1, 30,
        ["Измерьте температуру и сатурацию, если есть прибор", "Не идите на работу через силу", "Врач нужен сегодня — это не время ждать", "При одышке в покое — 112"],
        "Пневмонию нельзя вылечить дома без врача.");
    addRule(["asthma_like", "Похоже на бронхиальную астму", "wheeze", "dyspnea"], ["chest_tight", "dyspnea_night", "cough", "allergy_hint"], "терапевт", 7, 24,
        ["Отметьте, от чего становится легче, а от чего хуже", "Уберите домашнюю пыль и резкие запахи", "Станет тяжело дышать в покое — 112", "К пульмонологу или терапевту"],
        "Ингалятор подбирает врач, а не аптека.");
    addRule(["pleuritis", "Похоже на воспаление плевры", "chest_pain", "dyspnea"], ["fever", "cough_dry", "subfebrile"], "терапевт", 1, 20,
        ["Боль усиливается при вдохе — расскажите об этом врачу", "Не грейте грудь до осмотра", "К врачу в ближайшие дни", "Одышка в покое — 112"],
        "Боль, которая колет при вдохе, всегда требует осмотра.");
    addRule(["tuberculosis_check", "Стоит проверить на туберкулёз", "cough_long", "sweating"], ["night_sweat", "weight_down", "fever_long", "fatigue"], "терапевт", 14, 20,
        ["Сделайте флюорографию, если не делали год", "Кашель с кровью — к врачу без ожидания", "Сдайте общий анализ крови", "К терапевту в ближайшие дни"],
        "Долгий кашель с ночным потом — повод провериться, а не пугаться.");
    addRule(["hypotension", "Похоже на низкое давление", "pressure_low"], ["dizziness", "weakness", "cold_hands", "faint"], "терапевт", 5, 18,
        ["Вставайте медленно, сначала сядьте на край кровати", "Пейте достаточно воды", "Не пропускайте завтрак", "К врачу, если были обмороки"],
        "Кофе и солёное — не лечение давления.");
    addRule(["angina_heart", "Похоже на стенокардию", "chest_pain", "heart_after_load"], ["chest_tight", "dyspnea", "cold_sweat", "heart_ache_calm"], "кардиолог", 3, 26,
        ["Запишите, при какой нагрузке появляется боль и сколько длится", "Остановитесь и отдохните при эпизоде", "Боль в покое длится больше 10 минут или отдаёт в руку — 112", "К кардиологу с дневником"],
        "Боль, которая проходит в покое за минуты, всё равно требует осмотра.");
    addRule(["heart_attack_watch", "Похоже на проблемы с сердцем — нужна проверка", "chest_pain_left", "cold_sweat"], ["dyspnea", "nausea", "palpitations", "pressure_high"], "кардиолог", 0, 30,
        ["Не садитесь за руль", "Звоните 112, если боль в груди с потом или одышкой", "Пока ждёте — сидите и дышите медленно", "Не принимайте лекарства без назначения"],
        "Это не то состояние, где можно ждать до утра.");
    addRule(["edema", "Похоже на задержку жидкости", "swollen_legs", "swollen_face"], ["weight_up", "dyspnea_night", "fatigue"], "кардиолог", 5, 20,
        ["Мерьте давление утром и вечером", "Меньше соли", "Поднимите ноги на 10 минут в течение дня", "К терапевту или кардиологу"],
        "Отёки и одышка ночью вместе — повод для срочного визита.");
    addRule(["reflux", "Похоже на заброс кислоты", "heartburn"], ["sour_taste", "belly_upper", "cough_dry", "hoarse"], "гастроэнтеролог", 7, 22,
        ["Не ешьте за 3 часа до сна", "Поднимите изголовье кровати", "Уберите острое, жирное, кофе и газировку", "Боль за грудиной при нагрузке — 112, это может быть сердце"],
        "Изжогу нельзя годами гасить содой.");
    addRule(["ulcer", "Похоже на язву желудка", "belly_upper", "heartburn"], ["nausea", "vomit", "appetite_gone", "vomit_blood"], "гастроэнтеролог", 10, 22,
        ["Ешьте небольшими порциями", "Уберите обезболивающие из группы НПВС без врача", "Чёрный стул или кровь в рвоте — 112", "К гастроэнтерологу за обследованием"],
        "Язву проверяют гастроскопией, а не догадками.");
    addRule(["gallstones", "Похоже на камни в жёлчном", "belly_right", "belly_after_food"], ["nausea", "bloating", "sour_taste"], "гастроэнтеролог", 3, 22,
        ["Ешьте меньше жирного", "Питайтесь регулярно, без больших пауз", "Сильная боль под ребрами справа или желтизна — 112", "К гастроэнтерологу"],
        "Жёлчные колики часто повторяются по ночам после жирной еды.");
    addRule(["pancreatitis", "Похоже на панкреатит", "belly_upper", "nausea"], ["vomit", "belly_stab", "back_pain", "belly_after_food"], "гастроэнтеролог", 1, 24,
        ["Не ешьте до осмотра врача", "Не пейте алкоголь", "Сильная опоясывающая боль — 112", "К врачу сегодня"],
        "Панкреатит нельзя лечить «диетой на дому» при сильной боли.");
    addRule(["appendicitis", "Похоже на аппендицит — срочно", "belly_right", "nausea"], ["vomit", "fever", "appetite_gone", "belly_stab"], "скорую помощь", 0, 24,
        ["Не грейте живот", "Не принимайте обезболивающее до осмотра", "Звоните 112 — это не про «перетерпеть»", "Не ешьте и не пейте"],
        "Боль внизу справа, которая нарастает, — всегда срочно.");
    addRule(["gastroenteritis", "Похоже на кишечную инфекцию", "diarrhea", "nausea"], ["vomit", "belly_ache", "subfebrile", "spoiled_food"], "терапевт", 1, 22,
        ["Пейте раствор соли и сахара маленькими порциями", "Ешьте простое: рис, сухари, банан", "Кровь в стуле — к врачу", "Если не можешь пить — 112, есть риск обезвоживания"],
        "Антибиотики при такой инфекции нужны не всегда.");
    addRule(["food_poisoning", "Похоже на пищевое отравление", "spoiled_food", "diarrhea"], ["vomit", "nausea", "belly_ache", "fever"], "терапевт", 1, 22,
        ["Пейте воду небольшими порциями", "Не заставляйте себя есть в первые часы", "Сильная слабость, сухость во рту — к врачу", "Кровавый стул или температура выше 39 — к врачу сегодня"],
        "Сорбенты — по инструкции, а не «чем больше, тем лучше».");
    addRule(["constipation_like", "Похоже на запор", "constipation", "bloating"], ["belly_ache", "pain_defecation", "belly_after_food"], "гастроэнтеролог", 14, 18,
        ["Пейте воду и добавьте овощи", "Ходите по 20 минут после еды", "Не сидите в туалете с телефоном подолгу", "Кровь в стуле или вес падает — к врачу"],
        "Слабительные каждый день без врача — плохая идея.");
    addRule(["hemorrhoid", "Похоже на геморрой", "pain_defecation", "blood_stool"], ["constipation", "itching"], "уролог", 3, 18,
        ["Больше воды и клетчатки", "Не тужитесь подолгу в туалете", "Тёплые сидячие ванночки по 10 минут", "К врачу, если кровь алая и повторяется"],
        "Кровь в стуле надо показывать врачу, а не списывать на «шишку».");
    addRule(["cystitis", "Похоже на цистит", "pain_urine", "freq_urine"], ["belly_ache", "blood_urine", "dark_urine"], "уролог", 1, 22,
        ["Пейте больше воды", "Не терпите и ходите сразу", "При температуре выше 38 — к врачу сегодня", "Не грейте живот без осмотра"],
        "Антибиотик на цистит назначает врач.");
    addRule(["pyelonephritis", "Похоже на воспаление почек", "flank_pain", "fever"], ["chills", "pain_urine", "freq_urine", "nausea"], "уролог", 1, 26,
        ["Врач нужен сегодня", "Много воды", "Не грейте поясницу", "Озноб с температурой и болью в боку — 112"],
        "Почки не лечат дома: воспаление может стать тяжёлым.");
    addRule(["kidney_stone", "Похоже на камень в почке", "flank_pain", "blood_urine"], ["pain_urine", "nausea", "vomit"], "уролог", 1, 22,
        ["Сильная волнообразная боль — 112", "Пейте воду, если не тошнит", "Не терпите боль дольше часа", "К урологу за УЗИ"],
        "При боли с температурой нужна скорая, это может быть инфекция.");
    addRule(["kidney_colic", "Похоже на почечную колику", "flank_pain", "belly_stab"], ["nausea", "vomit", "blood_urine", "cold_sweat"], "уролог", 0, 20,
        ["Звоните 112, если сидишь согнувшись от боли", "Не грейте", "Обезболивающее — по инструкции, до осмотра лучше не еда", "К врачу сегодня"],
        "Почасовые качели боли — красный флаг.");
    addRule(["hypoglycemia", "Похоже на низкий сахар", "sudden_hunger", "tremor"], ["cold_sweat", "dizziness", "weakness", "eat_one_time"], "эндокринолог", 3, 22,
        ["Съешьте что-то сладкое и быстрое, если это повторяется после пропуска еды", "Не пропускайте приёмы пищи", "К врачу — надо проверить сахар", "За руль в таком состоянии не садитесь"],
        "Гипогликемия на диабете — отдельный разговор, нужен план от врача.");
    addRule(["vitamin_d", "Похоже на дефицит витамина D", "fatigue", "muscle_ache"], ["tired_always", "low_mood", "hair_dry", "sleep_insomnia"], "терапевт", 21, 18,
        ["Гуляйте на солнце хотя бы 20 минут", "Сдайте 25(OH)D", "Обсудите с врачом дозу витамина D", "Не пейте мегадозы без анализа"],
        "«Витамин D от всего» — не работает; нужен анализ.");
    addRule(["vitamin_b12", "Похоже на дефицит B12", "tingling", "fatigue"], ["hair_dry", "mucosa_sores", "word_search", "pale"], "терапевт", 21, 18,
        ["Сдайте B12 и общий анализ крови", "Обсудите с врачом питание", "Покалывание в пальцах нельзя игнорировать", "К терапевту"],
        "B12 не заменяют «витаминным комплексом с полки».");
    addRule(["dehydration", "Похоже на обезвоживание", "thirst", "hot_water_drink"], ["dark_urine", "dizziness", "weakness", "sun_long"], "терапевт", 0, 18,
        ["Пейте маленькими порциями", "Уйдите из жары", "Проверьте цвет мочи — она должна быть светлой", "Если нет мочи — 112"],
        "Пить литрами залпом после обезвоживания не нужно.");
    addRule(["heat_exhaustion", "Похоже на тепловое истощение", "sun_long", "sweating"], ["dizziness", "weakness", "nausea", "heat_room"], "терапевт", 0, 18,
        ["В прохладу и тень", "Пейте прохладную воду", "Расстегните тесное", "Спутанность сознания — 112"],
        "В жару не тренируйтесь через силу.");
    addRule(["insect_bite", "Похоже на укус насекомого", "itching", "rash"], ["fever", "chills", "fatigue"], "терапевт", 0, 16,
        ["Прохладный компресс на место укуса", "Не расчёсывайте", "Отёк лица или горла — 112", "К врачу, если покраснение растёт кольцом"],
        "Клеща надо аккуратно удалить и показать врачу.");
    addRule(["scabies_like", "Похоже на чесотку или похожую кожную инфекцию", "itching", "rash"], ["itching", "rash"], "дерматолог", 3, 18,
        ["Не чешите — помогает прохладный душ", "Постирайте бельё в горячей воде", "К дерматологу за осмотром", "Обработку назначают всем в доме"],
        "Пятна, похожие на чесотку, проверяют врачу, а не мазями из аптеки.");
    addRule(["urticaria_like", "Похоже на крапивницу", "hives", "itching"], ["allergy_hint", "rash", "sweating"], "аллерголог", 0, 20,
        ["Прохладный душ, не горячий", "Свободная одежда", "Отёк лица или губ — 112", "Запишите, что ели и с чем контактировали"],
        "Не расчёсывайте и не обливайтесь горячей водой.");
    addRule(["conjunctivitis_like", "Похоже на конъюнктивит", "eye_red", "eye_discharge"], ["itching", "vision_blur"], "офтальмолог", 1, 20,
        ["Не трогайте глаза грязными руками", "Своё полотенце и подушка", "К врачу за каплями", "Мутнеет зрение — к врачу сегодня"],
        "Чужие капли в глаза капать нельзя.");
    addRule(["dry_eye_like", "Похоже на сухость глаз", "eye_dry", "eye_red"], ["vision_blur", "headache"], "офтальмолог", 3, 16,
        ["Перерыв у экрана каждые 40 минут (правило 20-20-20)", "Моргайте чаще", "Увлажняющие капли обсудите с врачом", "Если зрение падает — к офтальмологу"],
        "Не капайте «сосудосуживающие» каждый день.");
    addRule(["stye_like", "Похоже на ячмень", "eye_bump", "eye_red"], ["eye_discharge", "eye_dry"], "офтальмолог", 0, 18,
        ["Тёплый компресс 10 минут 3 раза в день", "Не сдавливайте", "К врачу, если не проходит за неделю", "Косметику на глаза — пауза"],
        "Гнойник прокалывать нельзя.");
    addRule(["dental_pain", "Похоже на проблему с зубом", "tooth_pain"], ["bleed_gums", "headache", "fatigue"], "стоматолог", 0, 18,
        ["Щадящая еда", "Тёплое не горячее", "К стоматологу в ближайшие дни", "Отёк щеки с температурой — срочно"],
        "Обезболивающее на десну — не лечит и жжёт слизистую.");
    addRule(["gingivitis_like", "Похоже на воспаление дёсен", "bleed_gums", "tooth_pain"], ["mucosa_sores"], "стоматолог", 5, 16,
        ["Мягкая щётка и аккуратная чистка 2 раза в день", "Ирригатор помогает не всем", "К стоматологу на чистку", "Не бросайте чистку из-за крови"],
        "Кровь из дёсен — сигнал, а не норма.");
    addRule(["herpes_like", "Похоже на герпес", "herpes_lip", "mucosa_sores"], ["fever", "fatigue"], "терапевт", 0, 18,
        ["Пузырьки не трогать и не целовать", "Чистые руки", "Противовирусная мазь по инструкции", "К врачу, если распространилось по лицу"],
        "Не ковыряйте корку.");
    addRule(["fungus_like", "Похоже на грибок кожи", "fungus_hint", "itching"], ["dry_skin", "rash"], "дерматолог", 7, 18,
        ["Держите кожу сухой", "Меняйте носки ежедневно", "Своё полотенце", "К дерматологу"],
        "Чужие противогрибковые препараты использовать нельзя.");
    addRule(["acne_like", "Похоже на акне", "acne_hint", "rash"], ["itching", "self_criticism"], "дерматолог", 14, 16,
        ["Мягкое умывание 2 раза в день", "Не давите", "Новые средства — по одному за раз", "К дерматологу"],
        "Прыщи не связаны с «грязной кожей».");
    addRule(["eczema_like", "Похоже на экзему", "dry_skin", "itching"], ["rash", "insomnia", "stress_hint"], "дерматолог", 7, 18,
        ["Увлажняйте кожу без отдушек", "Не горячий душ", "Одежда из мягких тканей", "К дерматологу"],
        "Гормональные мази — только по назначению.");
    addRule(["back_pain_like", "Похоже на боль в спине", "back_pain", "long_sitting"], ["neck_pain", "muscle_ache", "back_after_sleep", "fingers_numb"], "невролог", 3, 20,
        ["Двигайтесь, но без рывков", "Перерыв у экрана каждые 40 минут", "Слабость в ноге или нарушение мочеиспускания — 112", "К неврологу, если боль держится больше двух недель"],
        "Лежание больше двух дней замедляет восстановление.");
    addRule(["neck_strain", "Похоже на напряжение шеи", "neck_pain", "long_sitting"], ["head_pressure", "headache", "fingers_numb"], "невролог", 3, 18,
        ["Экран на уровне глаз", "Мягкая разминка шеи", "Грелка на плечи не дольше 15 минут", "Онемение пальцев — к врачу"],
        "Резкие «щелчки» шеей делать нельзя.");
    addRule(["sciatica_like", "Похоже на защемление нерва", "sciatica", "back_pain"], ["fingers_numb", "movement_hard", "long_sitting"], "невролог", 3, 20,
        ["Хорошо двигайтесь, но без наклонов вперёд", "Тепло на поясницу", "К неврологу, если боль идёт по ноге больше недели", "Нога слабеет — к врачу срочно"],
        "Самодеятельные «вправления» опасны.");
    addRule(["joint_pain_like", "Похоже на боль в суставах", "joint_pain", "joint_morning"], ["joint_swell", "fatigue", "joint_hot"], "ревматолог", 14, 20,
        ["Запишите, какие суставы болят и когда", "Утренняя скованность дольше часа — к врачу", "Горячий сустав с температурой — к врачу", "Не грейте острый сустав"],
        "Суставы не любят самомассаж при воспалении.");
    addRule(["gout_like", "Похоже на подагру", "toe_pain", "joint_hot"], ["joint_swell", "joint_pain"], "ревматолог", 0, 20,
        ["Не ешьте солёное и мясное на несколько дней", "Много воды", "Не бинтуйте туго", "К врачу — это проверяется анализом"],
        "Приступ подагры нельзя пересидеть «на обезболивающих».");
    addRule(["injury_strain", "Похоже на травму мышцы", "bruise", "muscle_ache"], ["cant_put_weight", "swell_injury", "movement_hard"], "травмпункт", 0, 18,
        ["Холод на место ушиба в первые 20 минут", "Нога/рука — поднять выше", "Не наступать на больную ногу", "Невозможно опереться — к врачу"],
        "Растирать свежую травму нельзя.");
    addRule(["fracture_like", "Похоже на перелом", "swell_injury", "cant_put_weight"], ["bruise", "movement_hard", "fingers_numb"], "травмпункт", 0, 20,
        ["Не двигайте конечностью", "Звоните 112", "Не вправляйте сами", "Держите холод, пока не приедет помощь"],
        "Через «неловко согнутую» конечность вставать нельзя.");
    addRule(["apnea_like", "Похоже на апноэ во сне", "snore", "drowsy_day"], ["wake_early", "morning_headache", "fatigue"], "сомнолог", 14, 20,
        ["Попросите близкого отметить, есть ли остановки дыхания", "Не спите на спине", "Уберите алкоголь вечером", "К сомнологу"],
        "Апноэ — не «просто храп».");
    addRule(["restless_legs_like", "Похоже на беспокойные ноги", "legs_restless", "sleep_insomnia"], ["fatigue", "tension_body", "cold_hands"], "сомнолог", 14, 18,
        ["Прогуляйтесь вечером", "Уберите кофе после 14:00", "Массаж стоп", "К сомнологу или неврологу"],
        "Снотворное без врача не решает причину.");
    addRule(["chronic_fatigue_like", "Похоже на хроническую усталость", "tired_always", "fatigue"], ["weak_after_night", "attention_down", "sleep_bad", "muscle_ache"], "терапевт", 30, 20,
        ["Сдайте анализы: кровь, ферритин, ТТГ, сахар", "Сон 8 часов неделю", "Меньше нагрузки на неделю", "К терапевту искать причину"],
        "Усталость давно — это повод проверить тело, а не только силу воли.");
    addRule(["pms_like", "Похоже на ПМС", "period_pain_sym", "irritable"], ["mood_swings", "appetite_up", "energy_wave"], "гинеколог", 14, 18,
        ["Ведите календарь симптомов", "Двигайтесь каждый день", "Если сильно мешает — к гинекологу", "Не списывайте на ПМС любую боль"],
        "Симптомы каждый цикл в одни и те же дни — повод показаться врачу.");
    addRule(["dysmenorrhea_like", "Похоже на болезненные месячные", "period_pain_sym", "belly_ache"], ["nausea", "dizziness", "weakness"], "гинеколог", 3, 18,
        ["Тепло на живот", "Обезболивающее по инструкции", "К гинекологу, если боль мешает жить", "Боль с температурой — к врачу срочно"],
        "Терпеть месячную боль не обязательно.");
    addRule(["period_irregular_like", "Похоже на нарушение цикла", "period_irregular"], ["fatigue", "mood_swings", "weight_up", "hair_loss"], "гинеколог", 30, 18,
        ["Отметьте все даты месячных за 3 месяца", "К гинекологу", "Проверьте щитовидку и задержку беременности", "Резкая боль — к врачу"],
        "Цикл — важный индикатор, не игнорируйте сбой.");
    addRule(["pregnancy_like", "Возможна беременность", "pregnancy_possible", "fatigue"], ["nausea", "belly_ache", "weakness", "weight_up"], "гинеколог", 3, 20,
        ["Сделайте тест и повторите через 3 дня", "К гинекологу", "Кровь или резкая боль в животе — 112", "Скажите врачу обо всех лекарствах"],
        "Не принимайте лекарства «на всякий случай» до проверки.");
    addRule(["headache_tension_like", "Похоже на головную боль напряжения", "head_pressure", "head_after_stress"], ["neck_pain", "long_sitting", "head_half_day"], "терапевт", 3, 18,
        ["Перерыв у экрана каждые 40 минут", "Вода и прогулка", "Не голодайте", "Боль не проходит неделю — к врачу"],
        "Обезболивающее чаще 3 раз в неделю вызывает обратную боль.");
    addRule(["migraine_like", "Похоже на мигрень", "head_throbbing", "light_hurts"], ["sound_hurts", "nausea", "head_one_side", "halo_around"], "невролог", 6, 26,
        ["Тёмная тихая комната", "Обезболивающее в первые 30 минут — по инструкции", "Записывайте триггеры", "Приступы чаще 4 раз в месяц — к неврологу"],
        "Не глотайте три обезболивающих подряд.");
    addRule(["cluster_headache_like", "Похоже на сильную головную боль — нужна проверка", "head_one_side", "eye_red"], ["thunder_head", "tearful", "headache"], "невролог", 1, 20,
        ["Запишите длительность приступа", "В темноту и тишину", "Самую сильную боль в жизни — 112", "К неврологу"],
        "Самая сильная боль в жизни — всегда повод для скорой.");
    addRule(["stroke_watch", "Похоже на нарушение мозгового кровообращения — срочно", "face_droop", "speech_loss"], ["weak_side", "balance_bad", "word_search"], "скорую помощь", 0, 30,
        ["Звоните 112 немедленно", "Запомните время начала", "Не давайте еду и питьё", "Не ждите «может, само пройдёт»"],
        "Каждая минута имеет значение.");
    addRule(["neuropathy_like", "Похоже на нарушение чувствительности", "tingling", "fingers_numb"], ["weak_side", "balance_bad", "tremor"], "невролог", 7, 18,
        ["Запишите, где и когда появляется покалывание", "К неврологу", "Сдайте витамины и сахар по назначению врача", "Слабость в руке — к врачу срочно"],
        "Покалывание в руках на компьютере — повод настроить рабочее место.");
    addRule(["vertigo_like", "Похоже на головокружение из-за вестибулярных причин", "vertigo_episode", "dizziness"], ["nausea", "ear_noise", "balance_bad"], "невролог", 1, 20,
        ["Не вставайте резко", "Держитесь за опору", "Не садитесь за руль", "Головокружение с речью или слабостью — 112"],
        "Такие приступы чаще всего проходят сами, но требуют осмотра.");
    addRule(["fainting_like", "Похоже на обморок", "faint", "dizziness"], ["cold_sweat", "weakness", "heart_slow"], "кардиолог", 0, 20,
        ["Сядьте или лягте, поднимите ноги", "Пейте воду", "Другой обморок за 6 месяцев — к кардиологу", "Обморок с болью в груди — 112"],
        "Потеря сознания за рулём — причина сменить старый велосипед на «стоп».");
    addRule(["seizure_watch", "Похоже на приступ с судорогами — срочно", "seizure", "unconscious"], ["memory_loss", "tremor", "fever_high"], "невролог", 0, 30,
        ["Звоните 112", "Не держите человека и ничего не вставляйте в рот", "Подложите мягкое под голову", "Отметьте время приступа"],
        "Впервые случившийся приступ — повод для скорой.");
    addRule(["meningitis_watch", "Похоже на менингит — срочно", "neck_stiff", "headache"], ["fever", "light_hurts", "rash", "unconscious"], "скорую помощь", 0, 30,
        ["Звоните 112 немедленно", "Не грейте голову", "Запомните, когда появились симптомы", "Не оставляйте человека одного"],
        "Сильная головная боль с твёрдой шеей — повод для скорой.");
    addRule(["anxiety_body", "Похоже на тревожные реакции в теле", "heart_psy", "tension_body"], ["somatic_lot", "stomach_psy", "anxiety", "stress_hint"], "терапевт", 14, 20,
        ["Дыхание 4–6: вдох 4 секунды, выдох 6", "Найдите три предмета вокруг и назовите их", "Ограничьте новости на день", "Психотерапия — по запросу"],
        "Такое ощущение реально, но телу нужен не смелость, а режим.");
    addRule(["pressure_high_like", "Похоже на подъём давления", "pressure_high", "headache"], ["halo_around", "face_flush", "palpitations", "ear_noise"], "кардиолог", 3, 20,
        ["Сядьте и посидите спокойно 5 минут, потом измерьте ещё раз", "Записывайте давление утром и вечером", "Меньше соли и кофеина", "Давление выше 180/120 или боль в груди — 112"],
        "Не снижайте давление пачками таблеток.");
    addRule(["cold_start", "Похоже на начало простуды", "sneeze", "hoarse"], ["subfebrile", "cough", "tension_body", "night_sweat"], "терапевт", 1, 14,
        ["Сон и тепло", "Тёплое питьё", "Держите руки чистыми", "Если хуже на 3-й день — к врачу"],
        "Витамин C «от простуды» — не защита, а трата.");
    addRule(["dyspnea_watch", "Похоже на одышку — нужна проверка", "dyspnea_rest", "dyspnea"], ["dyspnea_night", "chest_tight", "swollen_legs"], "терапевт", 1, 24,
        ["Одышка в покое — 112", "Считайте пульс и дыхание", "Запишите, было ли у вас давление раньше", "К терапевту в ближайшие дни"],
        "Одышка в покое — срочно, а не «потом».");
    addRule(["swelling_legs", "Похоже на отёк ног", "swollen_legs"], ["weight_up", "dyspnea", "fatigue"], "кардиолог", 7, 20,
        ["На 10 минут поднимайте ноги несколько раз в день", "Меньше соли", "Мерьте давление", "Отёк только одной ноги с болью — 112"],
        "Односторонний отёк может быть тромбозом.");
    addRule(["weight_change", "Похоже на изменение веса из-за гормонального шума", "weight_up", "fatigue"], ["cold_hands", "hair_loss", "swollen_face", "appetite_gone"], "эндокринолог", 21, 18,
        ["Взвешивайтесь утром раз в неделю", "Сдайте ТТГ и глюкозу", "Обсудите с врачом щитовидку", "Резкий привес за месяц — к врачу"],
        "Гормоны не лечат диетами.");
    addRule(["allergy_like_food", "Похоже на пищевую аллергию", "allergy_hint", "rash"], ["diarrhea", "itching", "hives", "nausea"], "аллерголог", 0, 20,
        ["Запишите, что ели за 2 часа", "Прохладный душ", "Отёк лица, губ, языка — 112", "К аллергологу"],
        "Не проверяйте аллергены «на себе».");
    addRule(["insomnia_body", "Похоже на бессонницу, связанную с телом", "sleep_insomnia", "sleep_bad"], ["wake_early", "fatigue", "night_sweat", "drowsy_day"], "сомнолог", 14, 20,
        ["Вставайте в одно время даже в выходные", "Кровать — только для сна", "Не спите днём дольше 20 минут", "К сомнологу, если месяц без сна"],
        "Мелатонин — только по совету врача.");
    addRule(["prostatitis_like", "Похоже на простатит", "pelvic_pain", "freq_urine"], ["pain_urine", "urinate_kidney", "weakness"], "уролог", 3, 18,
        ["К урологу", "Пейте воду", "Не переохлаждайтесь", "Температура — к врачу срочно"],
        "Не лечите простату «прогревом».");
    addRule(["urine_odour", "Похоже на изменение мочи", "urine_smell", "dark_urine"], ["freq_urine", "thirst", "hot_water_drink"], "уролог", 3, 16,
        ["Пейте больше воды", "Проверьте цвет мочи утром", "К врачу на анализ мочи", "Боль при мочеиспускании — к врачу"],
        "Тёмная моча без жажды — тоже повод для анализа.");
    addRule(["blood_in_stool", "Похоже на кровь в стуле — нужна проверка", "blood_stool", "constipation"], ["pain_defecation", "blood_urine", "hemorrhoid"], "гастроэнтеролог", 1, 24,
        ["Не списывайте кровь на «трещину» без осмотра", "К гастроэнтерологу", "Чёрный стул — 112", "Много крови — 112"],
        "Кровь в стуле всегда проверяют.");
    addRule(["gall_colic", "Похоже на жёлчную колику", "belly_right", "belly_stab"], ["vomit", "nausea", "cold_sweat", "sour_taste"], "гастроэнтеролог", 0, 22,
        ["Не ешьте жирное", "Сильная боль с температурой — 112", "К врачу сегодня", "Не грейте правый бок"],
        "Печень и жёлчный пузырь не любят самолечения.");
    addRule(["ulcer_bleeding_watch", "Похоже на кровотечение из желудка — срочно", "black_stool", "vomit_blood"], ["belly_upper", "fever_high", "fatigue"], "скорую помощь", 0, 30,
        ["Звоните 112 немедленно", "Не принимайте обезболивающие до врача", "Не ешьте и не пейте", "Лежите на боку, если тошнит"],
        "Чёрный стул — признак внутреннего кровотечения.");
    addRule(["hernia_like", "Похоже на грыжу", "belly_stab", "belly_ache"], ["constipation", "bloating", "movement_hard"], "гастроэнтеролог", 7, 16,
        ["Не поднимайте тяжести", "Не тужитесь", "Сильная боль с выпячиванием — 112", "К врачу"],
        "Грыжу не вправляют самостоятельно.");
    addRule(["tooth_abscess", "Похоже на воспаление зуба", "tooth_pain", "swollen_face"], ["headache", "chills", "fever", "swallow_hard"], "стоматолог", 0, 20,
        ["К стоматологу сегодня", "Тёплое питьё", "Отёк лица с температурой — 112", "Не грейте щёку"],
        "Воспаление зуба может распространиться на шею.");
    addRule(["eye_emergency", "Похоже на проблему с глазом — срочно", "eye_red", "vision_blur"], ["headache", "halo_around", "nausea"], "офтальмолог", 0, 22,
        ["Зрачок не двигается или глаз смотреть в свет — к врачу сегодня", "Не трите глаз", "Резкое падение зрения — к врачу сегодня", "Не капайте чужие капли"],
        "Острые проблемы с глазом требуют осмотра в тот же день.");
    addRule(["breathing_watch", "Похоже на трудности с дыханием", "dyspnea", "chest_tight"], ["wheeze", "dyspnea", "swallow_hard"], "терапевт", 1, 22,
        ["Одышка в покое — 112", "Отметьте, когда становится хуже", "К терапевту в ближайшие дни", "Не тренируйтесь через силу"],
        "Если трудно говорить целыми фразами — звоните 112.");
    addRule(["cold_exposure", "Похоже на переохлаждение", "cold_long", "cold_hands"], ["tremor", "dyspnea", "fatigue", "unconscious"], "терапевт", 0, 16,
        ["Согрейтесь, снимите мокрое", "Тёплое питьё", "Растирать кожу, если она побелела, нельзя", "Спутанность — 112"],
        "Тепловой и холодовой ожог не греют мгновенно.");
    addRule(["sun_overexposure", "Похоже на отравление солнцем/тепловым ударом", "sun_long", "headache"], ["nausea", "dizziness", "confusion", "sweating"], "терапевт", 0, 20,
        ["В тень и прохладу", "Пейте воду", "Прохладные влажные компрессы", "Спутанность или горячая кожа — 112"],
        "В жару не загорайте «до результата».");
    addRule(["allergy_skin_season", "Похоже на сезонную кожную реакцию", "allergy_hint", "itching"], ["rash", "sneeze", "runny_nose", "hives"], "дерматолог", 3, 16,
        ["Душ прохладный и быстрый", "Увлажнение без отдушек", "Запишите, когда стало хуже", "К врачу, если не проходит неделю"],
        "Не используйте гормональные мази без врача.");
    addRule(["overwork_body", "Похоже на перегрузку тела", "load_high", "tired_always"], ["fatigue", "attention_down", "irritable", "sleep_bad"], "терапевт", 14, 18,
        ["Один день без работы и экрана", "Сон 8 часов", "Меньше задач на неделю", "К врачу, если без сил больше месяца"],
        "Отдых в одну ночь не закрывает месяц перегруза.");
    addRule(["smoking_link", "Похоже на проблему, связанную с курением", "smoking_hint", "cough"], ["cough_long", "heart_after_load", "cold_hands"], "терапевт", 14, 18,
        ["Отметьте, когда курите больше всего", "Выберите дату отказа", "Обсудите с врачом вспомогательные средства", "Курите давно — проверьте лёгкие и сердце"],
        "Курение не «лечит» тревогу.");
    addRule(["throat_lump", "Похоже на ощущение кома в горле", "swallow_hard", "sore_throat"], ["anxiety", "tension_body", "cough_dry", "hoarse"], "лор", 7, 18,
        ["Не откашливайтесь через силу", "Тёплое питьё", "К ЛОРу для осмотра", "Скажите врачу, проходит ли ощущение во сне"],
        "Глотание затруднено всегда — к врачу срочно.");
    addRule(["nose_bleed", "Похоже на склонность к кровотечениям из носа", "runny_nose", "pressure_high"], ["itching", "headache"], "лор", 3, 14,
        ["Наклонитесь вперёд", "Дышите ртом", "Прижмите крыло носа на 10 минут", "Кровь не останавливается 20 минут — 112"],
        "Запрокидывать голову нельзя.");
    addRule(["sun_heat_mix", "Похоже на реакцию на жару", "heat_room", "fatigue"], ["dizziness", "headache", "sweating", "hot_water_drink"], "терапевт", 0, 16,
        ["В прохладное помещение", "Пейте воду", "Снимите лишнюю одежду", "Купайтесь только в безопасности"],
        "Не оставляйте детей и животных в машине.");
    addRule(["sugar_link", "Похоже на сахарную зависимость", "sugar_hint", "appetite_up"], ["weight_up", "fatigue", "energy_wave", "thirst"], "эндокринолог", 21, 16,
        ["Замените сладкие напитки водой", "Сладкое — после еды, а не вместо", "Проверьте глюкозу", "К врачу, если вес растёт"],
        "Скачок сахара — причина усталости через час.");
    addRule(["period_cramps_heavy", "Похоже на сильные месячные боли", "period_pain_sym", "period_irregular"], ["nausea", "faint", "blood_stool", "weakness"], "гинеколог", 3, 20,
        ["Тепло на живот", "Обезболивающее по инструкции", "К гинекологу", "Очень сильная боль — к врачу сегодня"],
        "Настолько сильная боль, что вы плачете — не норма.");
    addRule(["covid_flu", "Похоже на COVID-19 или грипп", "fever", "cough"], ["taste_smell", "fatigue", "sore_throat", "dyspnea"], "терапевт", 1, 20,
        ["Тест на COVID-19, если доступен", "Изолируйтесь от пожилых родственников", "Следите за дыханием", "Одышка — 112"],
        "Сатурацию измеряют, а не «на слух».");
    addRule(["co2_headache", "Похоже на головную боль от духоты", "heat_room", "headache"], ["head_pressure", "fatigue", "dizziness"], "терапевт", 0, 14,
        ["Проветрите помещение", "Попейте воды", "Прогуляйтесь 10 минут", "Не сидите в закрытой машине с двигателем"],
        "Открытое окно — бесплатный и обязательный шаг.");
    addRule(["light_epilepsy_doubt", "Похоже на необычные ощущения в голове — нужна консультация", "halo_around", "headache"], ["dizziness", "memory_loss", "word_search"], "невролог", 3, 18,
        ["Запишите, что было перед приступом ощущений", "К неврологу", "Не садитесь за руль при эпизодах", "Потеря сознания — к врачу срочно"],
        "ЭЭГ назначает врач, а не интернет.");

    /* ============ РАСШИРЕНИЕ: психологические правила ============ */
    addMindRule(["dysthymia", "Похоже на длительную подавленность", "low_mood", "months_low_mood"], ["anhedonia", "fatigue", "apathy", "sleep_bad"], "психотерапевт", 60, 24,
        ["Запишите, что приносило радость до этого", "Одна маленькая привычка в день", "Свет и прогулки утром", "К психотерапевту — это не «характер»"],
        "Тянущееся годами — тоже лечится.");
    addMindRule(["adjustment", "Похоже на трудную адаптацию к переменам", "change_adapt", "stress_hint"], ["anxiety", "sleep_bad", "irritable", "lonely"], "психолог", 14, 20,
        ["Назовите, что изменилось и что вы потеряли", "Держите простую рутину", "Поговорите с близким", "К психологу, если через месяц лучше не становится"],
        "Человеку нужно время, а не «взять себя в руки».");
    addMindRule(["acute_stress_psy", "Похоже на острую стрессовую реакцию", "mood_after_loss", "stress_hint"], ["anxiety", "nightmares", "tearful", "sleep_bad"], "психолог", 3, 20,
        ["Назовите три предмета вокруг", "Позвоните близкому и расскажите", "Не принимайте важных решений сутки", "К психологу, если не легчает 2 недели"],
        "Шок — не слабость.");
    addMindRule(["grief_psy", "Похоже на переживание утраты", "mood_after_loss", "sleep_bad"], ["tearful", "lonely", "apathy", "appetite_gone"], "психолог", 30, 20,
        ["Разрешите себе плакать и говорить о человеке", "Не ставьте себе срок «прийти в себя»", "Ешьте хотя бы понемногу", "К психологу — это помогает, а не «помогает забыть»"],
        "Горе не лечат таблетками без врача.");
    addMindRule(["ptsd_like", "Похоже на последствия тяжёлого события", "flashbacks", "nightmares"], ["fear_const", "tension_body", "sleep_bad", "withdrawn"], "психотерапевт", 30, 22,
        ["При «накрывании» — 5-4-3-2-1", "Не оставайтесь с этим один", "К специалисту по травме", "Алкоголь не помогает, хоть и кажется"],
        "ПТСР лечится, и лечится хорошо.");
    addMindRule(["social_anxiety_psy", "Похоже на социальную тревожность", "fear_social", "dependence"], ["anxiety", "withdrawn", "tension_body", "fear_const"], "психотерапевт", 21, 20,
        ["Начните с одного маленького контакта в день", "Запишите, что случилось реально", "Подготовьте одну тему для разговора", "К психотерапевту"],
        "Страх оценки — навык, который тренируется.");
    addMindRule(["ocd_psy", "Похоже на навязчивости", "obsessive", "rituals"], ["anxiety", "fear_const", "attention_down", "affects_work"], "психотерапевт", 14, 24,
        ["Отложите ритуал на 2 минуты", "Запишите мысль и реакцию", "К психотерапевту (КПТ)", "Не отменяйте всё резко"],
        "Навязчивости не говорят о вас ничего плохого.");
    addMindRule(["health_anxiety", "Похоже на тревогу о здоровье", "health_fear", "somatic_lot"], ["anxiety", "bad_forecast", "attention_down", "pressure_high"], "психотерапевт", 14, 22,
        ["Ограничьте часы болезни в интернете", "Медицинский разбор — с врачом, а не с поиском", "Запишите, сколько раз за день думали о болезни", "К психотерапевту"],
        "Постоять в очереди к врачу — полезнее, чем искать симптом в сети.");
    addMindRule(["panic_like", "Похоже на панические эпизоды", "panic_attack", "fear_const"], ["palpitations", "dyspnea", "dizziness", "withdrawn"], "психотерапевт", 7, 24,
        ["Дышите медленно: вдох 4, выдох 6", "Помните: это страшно, но не опасно", "Записывайте эпизоды", "К психотерапевту"],
        "Избегание мест, где было страшно, усиливает тревогу.");
    addMindRule(["burnout_psy2", "Похоже на эмоциональное выгорание", "burnout", "load_high"], ["exhausted", "irritable", "attention_down", "sleep_bad"], "психолог", 30, 22,
        ["Сократите хотя бы одну нагрузку на 2 недели", "Обсудите обязанности с руководителем", "День без работы", "К психологу"],
        "Отдых не спасает, если перегруз не уменьшить.");
    addMindRule(["codep_psy", "Похоже на созависимые отношения", "control_people", "lonely"], ["guilt", "dependence", "self_criticism", "alcohol_hint"], "психотерапевт", 30, 18,
        ["Назовите одно своё желание на месяц", "Обсудите границы с психотерапевтом", "Не решайте все проблемы другого", "Поддержите группу помощи — тоже работает"],
        "Спасательство — не любовь.");
    addMindRule(["eating_restrict_psy", "Похоже на ограничение еды", "restrict_eating", "body_bad"], ["self_criticism", "weight_down", "withdrawn", "anxiety"], "психотерапевт", 21, 22,
        ["Не оставайтесь с этим в одиночку", "К психотерапевту, который работает с питанием", "Не садитесь на диеты", "Покажитесь врачу по соматике"],
        "Длительное ограничение еды опасно для тела.");
    addMindRule(["binge_eating_psy", "Похоже на переедание с приступами", "binge", "overeating"], ["guilt", "weight_up", "stress_hint", "body_bad"], "психотерапевт", 14, 20,
        ["Не пропускайте приёмы пищи", "Запишите триггер приступа", "Не голодайте после срыва", "К психотерапевту"],
        "Срыв — данные, а не приговор.");
    addMindRule(["alcohol_psy", "Похоже на проблему с алкоголем", "cravings_missing", "alcohol_hint"], ["substance_morning", "control_bad", "sleep_bad", "irritable"], "нарколог", 14, 22,
        ["Отметьте, сколько вы пьёте за неделю", "Не «лечите» похмелье новой дозой", "К наркологу", "Не бросайте резко при ежедневном пьянстве без врача"],
        "Резкий отказ при сильной зависимости может быть опасен.");
    addMindRule(["nicotine_psy", "Похоже на проблему с никотином", "nicotine_missing", "smoking_hint"], ["cravings_missing", "anxiety", "irritable"], "нарколог", 14, 18,
        ["Выберите дату отказа", "Уберите триггеры", "Обсудите с врачом вспомогательные средства", "Каждая попытка — шаг"],
        "Не курите «одну» — это возвращает привычку.");
    addMindRule(["gaming_psy", "Похоже на зависимость от игр и экрана", "gaming_hint", "gaming_control"], ["sleep_bad", "withdrawn", "putting_off", "irritable"], "психотерапевт", 14, 20,
        ["Определите часы без экрана", "Кровать — без телефона", "Уберите игру на 2 дня и посмотрите, как вы себя чувствуете", "К психотерапевту"],
        "Полный запрет за один день чаще срывается.");
    addMindRule(["procrastination_psy2", "Похоже на прокрастинацию", "putting_off", "start_trouble"], ["attention_down", "self_criticism", "guilt", "prone_chaos"], "психолог", 14, 18,
        ["Разделите задачу на шаги по 5 минут", "Начните за 2 минуты — без ожидания готовности", "Отметьте, что вызывает страх", "К психологу"],
        "Прокрастинация — не лень, а защита от тревоги.");
    addMindRule(["bipolar_manic_like", "Похоже на подъём настроения — нужен врач", "elevated_energy", "sleep_short"], ["spend_money", "interest_new", "irritable", "flashbacks"], "психиатр", 3, 24,
        ["Запишите, сколько вы спите и тратите", "Сократите ночную работу", "Попросите близких помочь с тратами", "К психиатру"],
        "На пике подъёма траты и решения лучше отложить.");
    addMindRule(["addiction_other", "Похоже на зависимость от веществ или азарта", "cravings_missing", "control_bad"], ["spend_money", "guilt", "withdrawn", "nicotine_missing"], "нарколог", 30, 18,
        ["Отметьте дни трезвости в календаре", "Найдите человека, которому можно сообщить о срыве", "К наркологу или в группу помощи", "Не решайте это в одиночку"],
        "Зависимость лечится, но не силой воли за один день.");
    addMindRule(["psychosis_watch", "Похоже на состояние, которое требует врача срочно", "attention_down", "fear_const"], ["withdrawn", "sleep_short", "decide_hard", "lonely"], "психиатр", 0, 20,
        ["Позвоните врачу или 112", "Не оставайтесь один", "Не спорьте с ощущениями — просто будьте рядом", "Уберите опасные предметы"],
        "Такое состояние требует помощи врача, а не спора.");
    addMindRule(["self_esteem_psy", "Похоже на низкую самооценку", "self_criticism", "guilt"], ["fear_court", "withdrawn", "anxiety", "tearful"], "психолог", 30, 18,
        ["Запишите три факта о себе, которые вы сами себе не признаёте хорошими", "Отметьте один страх и один раз сделайте наоборот", "К психологу", "Не обсуждайте себя в третьем лице"],
        "Низкая самооценка — не запрет на жизнь.");
    addMindRule(["anger_psy", "Похоже на проблему с гневом", "anger_burst", "irritable"], ["tension_body", "guilt", "sleep_bad", "stress_hint"], "психотерапевт", 14, 20,
        ["Назовите момент, когда злость нарастает", "Считайте до 10, дышите", "Выйдите из ситуации на 5 минут", "К психотерапевту или на тренинг"],
        "Гнев — сигнал, а не враг; разрушать его в отношениях не нужно.");
    addMindRule(["agoraphobia_like", "Похоже на страх выхода из дома", "withdrawn", "fear_const"], ["panic_attack", "lonely", "fear_alone", "anxiety"], "психотерапевт", 30, 20,
        ["Начните с 5 минут у подъезда", "Идите по шагам с поддержкой близкого", "Запишите, что произошло на самом деле", "К психотерапевту"],
        "Избегание уменьшает страх сегодня и растит его завтра.");
    addMindRule(["insomnia_psy2", "Похоже на бессонницу, связанную с тревогой", "sleep_insomnia", "anxiety"], ["wake_early", "sleep_short", "fatigue", "attention_down"], "сомнолог", 14, 22,
        ["Вставайте в одно время", "Не лежите в постели часами", "Экран — до 1 часа, а не в постель", "К сомнологу или психотерапевту"],
        "«Попытаться уснуть» не работает; работает режим.");
    addMindRule(["loneliness_psy", "Похоже на переживание одиночества", "lonely", "withdrawn"], ["low_mood", "apathy", "sleep_bad", "self_criticism"], "психолог", 30, 18,
        ["Напишите одному человеку сегодня", "Возьмите одно регулярное групповое занятие", "Не ставьте план «подружиться со всеми»", "К психологу"],
        "Одиночество — не приговор, это повод для маленьких шагов.");
    addMindRule(["avoidance_psy", "Похоже на избегание", "withdrawn", "putting_off"], ["putting_off", "anxiety", "fear_const", "guilt"], "психотерапевт", 30, 18,
        ["Выпишите три ситуации, которых избегаете", "Начните с самой лёгкой", "Разделите шаг на 3 части", "К психотерапевту"],
        "Каждое избегание делает следующий шаг тяжелее.");
    addMindRule(["suicidal_psy", "Внимание: есть слова о том, чтобы исчезнуть", "death_wish", "suicidal"], ["hopeless", "emptiness", "self_harm", "lonely"], "психиатр", 0, 12,
        ["Позвоните 112 или на 8-800-2000-122", "Не оставайтесь один", "Уберите опасное с расстояния руки", "К психологу или психиатру как можно скорее"],
        "Так бывает, но с этим можно справиться — и не в одиночку.");
    addMindRule(["self_harm_watch", "Внимание: упомянуто самоповреждение", "self_harm", "lonely"], ["hopeless", "emptiness", "guilt", "death_wish"], "психиатр", 0, 12,
        ["Позвоните 112 или 8-800-2000-122", "Позовите человека, которому доверяете", "Уберите предметы, которыми можно навредить", "К психологу или психиатру"],
        "Это не позор и не «плохость» — это сигнал о помощи.");
    addMindRule(["somatic_psych", "Похоже на постоянные боли в теле без причины", "somatic_lot", "heart_psy"], ["stomach_psy", "tension_body", "anxiety", "fatigue"], "психотерапевт", 30, 20,
        ["Заведите дневник, где болит и что перед этим было", "Проверьте тело у врача — это не «в голове»", "Дыхание 4–6", "К психотерапевту"],
        "Тело и психика связаны, и это реальные ощущения.");
    addMindRule(["shy_psy", "Похоже на застенчивость, которая мешает", "withdrawn", "fear_social"], ["dependence", "fear_const", "lonely", "anxiety"], "психолог", 30, 16,
        ["Выпишите одну цель общения на неделю", "Начните с короткого вопроса", "Отметьте, что было не так страшно, как вышло", "К психологу"],
        "Практика важнее, чем «правильные слова».");

    RULES[RULES.length - 1].danger = true;
    var SUICIDE_RULE_IDS = { self_harm_rule: 1, suicidal_psy: 1, self_harm_watch: 1 };
    for (var rsi = 0; rsi < RULES.length; rsi++) if (SUICIDE_RULE_IDS[RULES[rsi].id]) RULES[rsi].danger = true;

    var RULES_SEEN = {};
    (function () {
        var out = [], i, r;
        for (i = 0; i < RULES.length; i++) {
            r = RULES[i];
            if (!r || !ID_RE.test(String(r.id || ""))) continue;
            if (RULES_SEEN[r.id]) continue;
            RULES_SEEN[r.id] = 1;
            out.push(r);
        }
        RULES.length = 0;
        for (i = 0; i < out.length; i++) RULES.push(out[i]);
    })();

    var DOCTOR_REC = {
        "терапевт": { who: "ТЕРАПЕВТ", hint: "первый шаг почти всегда он" },
        "невролог": { who: "НЕВРОЛОГ", hint: "голова, нервы, спина" },
        "гастроэнтеролог": { who: "ГАСТРОЭНТЕРОЛОГ", hint: "желудок и кишечник" },
        "эндокринолог": { who: "ЭНДОКРИНОЛОГ", hint: "щитовидка и сахар" },
        "кардиолог": { who: "КАРДИОЛОГ", hint: "сердце и давление" },
        "дерматолог": { who: "ДЕРМАТОЛОГ", hint: "кожа и сыпь" },
        "уролог": { who: "УРОЛОГ", hint: "почки и мочевой пузырь" },
        "лор": { who: "ЛОР", hint: "нос, горло, ухо" },
        "психотерапевт": { who: "ПСИХОТЕРАПЕВТ", hint: "беседа и психотерапия" },
        "психиатр": { who: "ПСИХИАТР", hint: "если нужна медикаментозная помощь" },
        "психолог": { who: "ПСИХОЛОГ", hint: "разбор выгорания и нагрузки" },
        "сомнолог": { who: "СОМНОЛОГ", hint: "сон" },
        "аллерголог": { who: "АЛЛЕРГОЛОГ", hint: "аллергия" },
        "ревматолог": { who: "РЕВМАТОЛОГ", hint: "суставы" },
        "нарколог": { who: "НАРКОЛОГ", hint: "зависимости" }
    };

    function scoreRule(rule, ctx) {
        var core = [], extra = [], i;
        for (i = 0; i < rule.core.length; i++) {
            var sid = rule.core[i];
            if (ctx.map[sid]) core.push({ sid: sid, days: ctx.map[sid].days, level: ctx.map[sid].maxLevel });
        }
        if (!core.length) return { score: 0, core: [], extra: [], streak: 0, spanDays: 0 };
        var sum = 0;
        for (i = 0; i < core.length; i++) sum += core[i].level >= 4 ? 1.15 : 1;
        for (i = 0; i < rule.extra.length; i++) if (ctx.map[rule.extra[i]]) extra.push({ sid: rule.extra[i] });
        var cover = rule.core.length ? core.length / rule.core.length : 0;
        var score = 22 * sum * cover;
        score += extra.length * 9;
        var span = 0;
        for (i = 0; i < core.length; i++) {
            var d = parseInt(String(ctx.map[core[i].sid].firstDate).replace(/-/g, "").slice(6), 10);
            if (span === 0 || ctx.map[core[i].sid].days > span) span = ctx.map[core[i].sid].days;
        }
        score += Math.min(12, span * 2);
        if (score > 100) score = 100;
        return { score: Math.round(score), core: core, extra: extra, streak: span, spanDays: span };
    }

/**
 * ЧАСТЬ 4: база знаний о состоянии — HTML-экран «Здоровье».
 */
    var KB_GROUP_IDS = [
        ["", "ВСЁ"],
        ["all_body", "СИМПТОМЫ ТЕЛА"],
        ["all_mind", "СИМПТОМЫ ПСИХИКИ"],
        ["temp", "ТЕМПЕРАТУРА"],
        ["head", "ГОЛОВА"],
        ["neuro", "НЕРВЫ"],
        ["resp", "ДЫХАНИЕ"],
        ["cardio", "СЕРДЦЕ"],
        ["gi", "ЖИВОТ"],
        ["uro", "ТУАЛЕТ"],
        ["skel", "СПИНА И СУСТАВЫ"],
        ["skin", "КОЖА И ГЛАЗА"],
        ["energy", "СИЛЫ"],
        ["sleep", "СОН"],
        ["mood", "НАСТРОЕНИЕ"],
        ["anx", "ТРЕВОГА"],
        ["emo", "ЭМОЦИИ"],
        ["eat", "ЕДА"]
    ];

    var KB_TEMPS = [35.6, 36.6, 37.5, 38.5, 39.2, 39.8];

    var KB_UI = {
        group: "all_body",
        sel: {},
        temp: "",
        duration: "",
        memo: "",
        kind: "all",
        result: null,
        lastRun: 0,
        done: {},
        open: {}
    };

    function kbResetSel() {
        KB_UI.sel = {};
        KB_UI.temp = "";
        KB_UI.duration = "";
        KB_UI.memo = "";
        KB_UI.done = {};
    }

    function kbSelList() {
        var out = [], k;
        for (k in KB_UI.sel) if (Object.prototype.hasOwnProperty.call(KB_UI.sel, k)) out.push(k);
        return out;
    }

    function kbSymList(group) {
        var out = [], i, s;
        for (i = 0; i < SYMPTOMS.length; i++) {
            s = SYMPTOMS[i];
            if (!group) { out.push(s); continue; }
            if (group === "all_body") { if (s.sys === "body") out.push(s); continue; }
            if (group === "all_mind") { if (s.sys === "mind") out.push(s); continue; }
            if (s.group === group) out.push(s);
        }
        return out;
    }

    function kbToggleSym(sid) {
        if (!SYM_BY_ID[sid]) return;
        if (KB_UI.sel[sid]) delete KB_UI.sel[sid];
        else KB_UI.sel[sid] = 1;
        KB_UI.result = null;
        click(520);
        render();
    }

    function kbStepHead(n, title, sub) {
        var h = [];
        h.push('<div class="h2-step-head">');
        h.push('<span class="h2-step-n">' + n + '</span>');
        h.push('<span class="h2-step-t">' + esc(title) + '</span>');
        if (sub) h.push('<span class="h2-step-s">' + esc(sub) + '</span>');
        h.push('</div>');
        return h.join("");
    }

    function kbBlock1Html() {
        var h = [], i, s, g, list;
        var selN = kbSelList().length;
        h.push('<div class="h2-card h2-kb1">');
        h.push(kbStepHead("01", "КАК Я СЕБЯ ЧУВСТВУЮ", selN ? "выбрано: " + selN : "отметь симптомы"));
        h.push('<div class="h2-groups">');
        for (g = 0; g < KB_GROUP_IDS.length; g++) {
            var gid = KB_GROUP_IDS[g][0];
            h.push('<button type="button" class="h2-grp' + (KB_UI.group === gid ? " on" : "") +
                '" data-act="kb-group" data-group="' + esc(gid) + '">' + esc(KB_GROUP_IDS[g][1]) + '</button>');
        }
        h.push('</div>');
        list = kbSymList(KB_UI.group);
        h.push('<div class="h2-sympick h2-kb-syms">');
        if (!list.length) h.push('<div class="h2-empty">В этой группе пусто.</div>');
        for (i = 0; i < list.length; i++) {
            s = list[i];
            h.push('<button type="button" class="h2-sym' + (KB_UI.sel[s.id] ? " on" : "") +
                (s.danger ? " red" : "") + (s.sys === "mind" ? " mind" : "") +
                '" data-act="kb-sym" data-sid="' + esc(s.id) + '">' + esc(s.name) + '</button>');
        }
        h.push('</div>');

        var picked = kbSelList();
        if (picked.length) {
            h.push('<div class="h2-micro" style="margin:8px 0 4px; color:var(--amber-dim);">ВЫБРАНО — ЖМИ, ЧТОБЫ УБРАТЬ</div>');
            h.push('<div class="h2-sympick">');
            for (i = 0; i < picked.length; i++) {
                h.push('<button type="button" class="h2-sym on" data-act="kb-unsym" data-sid="' + esc(picked[i]) + '">' +
                    esc(symName(picked[i])) + ' ✕</button>');
            }
            h.push('</div>');
        }

        h.push('<div class="h2-micro" style="margin:10px 0 4px; color:var(--amber-dim);">ТЕМПЕРАТУРА</div>');
        h.push('<div class="h2-sympick">');
        for (i = 0; i < KB_TEMPS.length; i++) {
            var tv = String(KB_TEMPS[i]).replace(".", ",");
            h.push('<button type="button" class="h2-sym' + (KB_UI.temp === String(KB_TEMPS[i]) ? " on" : "") +
                '" data-act="kb-temp" data-temp="' + esc(String(KB_TEMPS[i])) + '">' + esc(tv) + ' °C</button>');
        }
        h.push('<button type="button" class="h2-sym' + (!KB_UI.temp ? " on" : "") + '" data-act="kb-temp" data-temp="">нет</button>');
        h.push('</div>');

        h.push('<div class="h2-micro" style="margin:10px 0 4px; color:var(--amber-dim);">СКОЛЬКО ЭТО ДЛИТСЯ</div>');
        h.push('<div class="h2-sympick">');
        for (i = 0; i < DURATIONS.length; i++) {
            h.push('<button type="button" class="h2-sym' + (KB_UI.duration === DURATIONS[i].id ? " on" : "") +
                '" data-act="kb-dur" data-dur="' + esc(DURATIONS[i].id) + '">' + esc(DURATIONS[i].label) + '</button>');
        }
        h.push('</div>');

        h.push('<label class="h2-fld" style="margin-top:10px; display:block;"><span>ОПИШИ СВОИМИ СЛОВАМИ</span>' +
            '<textarea class="h2-input" data-kbin="memo" maxlength="' + MAX_MEMO + '" placeholder="например: с вечера ломит тело, температура 38,5, болей в груди нет">' +
            esc(KB_UI.memo) + '</textarea></label>');

        h.push('<div class="h2-row" style="margin-top:10px;">');
        h.push('<button type="button" class="h2-btn h2-btn-main g h2-kb-run" data-act="kb-run">ПРОАНАЛИЗИРОВАТЬ</button>');
        h.push('</div>');
        if (picked.length) {
            h.push('<div class="h2-row" style="margin-top:6px;">');
            h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="kb-reset">СБРОСИТЬ ВЫБОР</button>');
            h.push('</div>');
        }
        h.push('</div>');
        return h.join("");
    }

    function kbNoMeds(list) {
        var outA = [], i, t;
        for (i = 0; i < arrOf(list).length; i++) {
            t = String(list[i] || "");
            if (!t) continue;
            if (/\d+\s*(мг|мл|г\b)/i.test(t) || /таблет|препарат|антибиотик|обезболивающ|успокаивающ|выпейте\s+([а-я]+азин|[а-я]+ол|парацетамол|ибупрофен)/i.test(t)) continue;
            outA.push(t);
        }
        return outA;
    }

    function kbWord(c) {
        var n = num(c, 0);
        if (n >= 85) return "очень похоже";
        if (n >= 65) return "вероятно";
        if (n >= 35) return "возможно";
        return "маловероятно";
    }

    function kbCardHtml(g, sysLabel) {
        if (!g) return "";
        var h = [];
        h.push('<div class="h2-kbcard' + (g.urgent ? " urgent" : "") + '">');
        h.push('<div class="h2-kbcard-sys">' + esc(sysLabel) + (g.urgent ? " · СРОЧНО" : "") + '</div>');
        h.push('<div class="h2-kbcard-name">' + esc(g.name) + '</div>');
        h.push('<div class="h2-kbconf"><span class="w">' + esc(kbWord(g.confidence)) + '</span><span class="p">' +
            esc(g.confidence) + '%</span></div>');
        h.push(confBars(g.confidence));
        if (g.about) h.push('<div class="h2-why" style="margin-top:6px;">' + esc(g.about) + '</div>');
        var who = g.doctor ? (DOCTOR_REC[g.doctor] ? DOCTOR_REC[g.doctor].who : g.doctor) : "";
        h.push('<div class="h2-kbmeta">' + (who ? "ВРАЧ: " + esc(who) : "") +
            (g.icp ? '<span class="icp">МКБ-10 ' + esc(g.icp) + '</span>' : "") + '</div>');
        if (g.matched && g.matched.length) {
            var names = [];
            for (var i = 0; i < g.matched.length && i < 8; i++) names.push(symName(g.matched[i]));
            h.push('<div class="h2-micro" style="margin-top:4px;">СОВПАЛО: ' + esc(names.join(", ")) + '</div>');
        }
        if (g.repeatLines && g.repeatLines.length) {
            for (var r = 0; r < g.repeatLines.length && r < 4; r++) {
                h.push('<div class="h2-micro h2-kbrep">' + esc(g.repeatLines[r]) + '</div>');
            }
        }
        if (g.missing && g.missing.length) {
            var mn = [];
            for (var m = 0; m < g.missing.length && m < 5; m++) mn.push(symName(g.missing[m]));
            h.push('<div class="h2-micro" style="margin-top:4px; color:var(--ash);">НЕ ХВАТАЕТ ДЛЯ КАРТИНЫ: ' + esc(mn.join(", ")) + '</div>');
        }
        if (g.advice && g.advice.length) {
            h.push('<div class="h2-do"><div class="h2-do-h">ЧТО МОЖНО СДЕЛАТЬ</div><ol>');
            for (var k = 0; k < g.advice.length; k++) h.push('<li>' + esc(g.advice[k]) + '</li>');
            h.push('</ol></div>');
        }
        if (g.danger && g.danger.length) {
            h.push('<div class="h2-kbdanger"><b>СКОРАЯ 112, ЕСЛИ:</b> ' + esc(g.danger.join("; ")) + '</div>');
        }
        if (g.never) h.push('<div class="h2-note"><b>НЕ ДЕЛАЙТЕ:</b> ' + esc(g.never) + '</div>');
        h.push('</div>');
        return h.join("");
    }

    function kbTopPair(phys, ment, kind) {
        var h = [];
        if (kind === "physical") {
            h.push(kbCardHtml(phys, "ФИЗИЧЕСКОЕ"));
            return h.join("");
        }
        if (kind === "mental") {
            h.push(kbCardHtml(ment, "ПСИХОЛОГИЧЕСКОЕ"));
            return h.join("");
        }
        if (!phys && !ment) return "";
        h.push('<div class="h2-kb-pair">');
        if (phys) h.push('<div class="h2-kb-half">' + kbCardHtml(phys, "ФИЗИЧЕСКОЕ") + '</div>');
        if (ment) h.push('<div class="h2-kb-half">' + kbCardHtml(ment, "ПСИХОЛОГИЧЕСКОЕ") + '</div>');
        h.push('</div>');
        return h.join("");
    }

    function kbSosHtml(sos) {
        if (!sos) return "";
        var h = [];
        h.push('<div class="h2-sos">');
        h.push('<div class="h2-sos-t">' + esc(sos.title) + '</div>');
        h.push('<div class="h2-sos-w">' + esc(sos.why) + '</div>');
        h.push('<div class="h2-sos-num">112</div>');
        h.push('<div class="h2-sos-ph">');
        for (var i = 0; i < KB_PHONES.length; i++) {
            h.push('<div class="h2-sos-row"><span>' + esc(KB_PHONES[i].what) + '</span><a href="tel:' +
                esc(KB_PHONES[i].tel.replace(/[^0-9+]/g, "")) + '">' + esc(KB_PHONES[i].tel) + '</a></div>');
        }
        h.push('</div>');
        h.push('<div class="h2-sos-w" style="margin-top:6px;">Не оставайтесь один на один. Позвоните близкому человеку — сейчас, а не завтра.</div>');
        h.push('</div>');
        return h.join("");
    }

    function kbUrgentHtml(urgent) {
        if (!urgent || !urgent.length) return "";
        var h = [];
        h.push('<div class="h2-kburgent">');
        h.push('<div class="h2-kburgent-t">⚠ ТРЕБУЕТ ВНИМАНИЯ СЕЙЧАС</div>');
        for (var i = 0; i < urgent.length && i < 8; i++) {
            h.push('<div class="w">' + esc(urgent[i].why || urgent[i].title || urgent[i].id) + '</div>');
        }
        h.push('<div class="h2-kburgent-t" style="margin-top:6px;">ПОЗВОНИТЕ 112, ЕСЛИ СТАНОВИТСЯ ХУЖЕ</div>');
        h.push('<div class="h2-row"><button type="button" class="h2-btn h2-btn-dangerline g" data-act="show-emergency">ЭКСТРЕННЫЙ ЭКРАН</button></div>');
        h.push('</div>');
        return h.join("");
    }

    function kbBlock2Html(res) {
        var h = [], i, list = [];
        h.push('<div class="h2-card" id="kb-result">');
        h.push(kbStepHead("02", "ЧТО ЭТО МОЖЕТ БЫТЬ", res && res.lastRun ? "разбор готов" : "нажми ПРОАНАЛИЗИРОВАТЬ выше"));
        if (!res) {
            h.push('<div class="h2-empty">Здесь появится разбор: сначала самое похожее физическое состояние, затем психологическое. Если ничего не наберётся — так и скажем честно.</div>');
            h.push('</div>');
            return h.join("");
        }
        h.push('<div class="h2-kb-chips">');
        var kinds = [["all", "ВСЁ"], ["physical", "ФИЗИЧЕСКОЕ"], ["mental", "ПСИХОЛОГИЧЕСКОЕ"]];
        for (i = 0; i < kinds.length; i++) {
            h.push('<button type="button" class="h2-chip-k' + (KB_UI.kind === kinds[i][0] ? " on" : "") +
                '" data-act="kb-kind" data-kind="' + kinds[i][0] + '">' + kinds[i][1] + '</button>');
        }
        h.push('</div>');
        h.push(kbSosHtml(res.selfHarm));
        if (!res.selfHarm) {
            h.push(kbUrgentHtml(res.urgent));
            if (res.enough === false) {
                h.push('<div class="h2-find"><div class="h2-find-t">НУЖНО ЧУТЬ БОЛЬШЕ ДАННЫХ</div><div class="h2-why">' +
                    esc(res.needMoreText || "Отметь хотя бы два-три симптома.") + '</div></div>');
            } else {
                var phys = res.physical.length ? res.physical[0] : null;
                var ment = res.mental.length ? res.mental[0] : null;
                var pair = kbGroupsHtml(res.physical, res.mental);
                if (pair) h.push(pair);
                else h.push('<div class="h2-empty">Уверенно назвать одно состояние не получается. Это нормально — картина ещё не сложилась. Попробуй добавить симптомы и пересчитать.</div>');
                if (res.summary) h.push('<div class="h2-why h2-kbsum">' + esc(res.summary) + '</div>');
                if (KB_UI.kind === "all") {
                    if (res.physical.length > 1) {
                        h.push('<div class="h2-micro" style="margin:10px 0 4px; color:var(--amber-dim);">ЕЩЁ ФИЗИЧЕСКИЕ ВАРИАНТЫ</div>');
                        for (i = 1; i < res.physical.length; i++) h.push(kbMiniHtml(res.physical[i], "физ"));
                    }
                    if (res.mental.length > 1) {
                        h.push('<div class="h2-micro" style="margin:10px 0 4px; color:var(--amber-dim);">ЕЩЁ ПСИХОЛОГИЧЕСКИЕ ВАРИАНТЫ</div>');
                        for (i = 1; i < res.mental.length; i++) h.push(kbMiniHtml(res.mental[i], "псих"));
                    }
                } else if (KB_UI.kind === "physical") {
                    for (i = 1; i < res.physical.length; i++) h.push(kbMiniHtml(res.physical[i], "физ"));
                } else {
                    for (i = 1; i < res.mental.length; i++) h.push(kbMiniHtml(res.mental[i], "псих"));
                }
                if (res.text && res.text.length) {
                    h.push('<div class="h2-micro" style="margin-top:6px;">ИЗ ЗАМЕТКИ: ' + esc(res.text.join(", ")) + '</div>');
                }
            }
        }
        h.push('</div>');
        return h.join("");
    }

    function kbConfTxt(g) {
        return kbWord(g.confidence) + ", " + g.confidence + "%";
    }

    function kbSymNames(list, limit) {
        var names = [], i;
        for (i = 0; i < list.length && i < limit; i++) names.push(symName(list[i]));
        return names.join(", ");
    }

    function kbWhyText(g) {
        var m = kbSymNames(g.matched, 5);
        if (m) return "Совпало: " + m + ".";
        if (g.matched && g.matched.length) return "Совпало с рисунком из заметки.";
        return "Пока только общее сходство по описанию.";
    }

    function kbAskText(g) {
        var miss = kbSymNames(g.missing, 4);
        if (miss) return "Есть ли что-то из этого: " + miss + "?";
        return "Сколько это длится и что становится хуже?";
    }

    function kbNowText(g) {
        var a = arrOf(g.advice);
        if (a.length) return a[0];
        return "Записывайте самочувствие и пейте воду.";
    }

    function kbDoctorText(g) {
        var rec = g.doctor ? DOCTOR_REC[g.doctor] : null;
        var who = rec ? rec.who : (g.doctor || "терапевт");
        return who + (rec && rec.hint ? " — " + rec.hint : "");
    }

    function kbGroupCardHtml(g, top) {
        var h = [];
        h.push('<div class="h2-kbg-card' + (g.urgent ? " urg" : "") + (top ? " top" : "") + '" data-kbg="' + esc(g.id) + '">');
        h.push('<div class="h2-kbg-t"><b>' + esc(g.name) + '</b><span class="h2-kbg-w' + (g.confidence >= 65 ? " hi" : "") + '">' +
            esc(kbConfTxt(g)) + '</span></div>');
        h.push('<div class="h2-kbg-l"><b>Почему так ей кажется:</b> ' + esc(kbWhyText(g)) + '</div>');
        h.push('<div class="h2-kbg-l"><b>Что уточнить:</b> ' + esc(kbAskText(g)) + '</div>');
        h.push('<div class="h2-kbg-l"><b>Сейчас:</b> ' + esc(kbNowText(g)) + '</div>');
        h.push('<div class="h2-kbg-l"><b>К врачу:</b> ' + esc(kbDoctorText(g)) + '</div>');
        h.push('</div>');
        return h.join("");
    }

    function kbGroupPadHtml(pad) {
        var tip = pad === 0 ? "Пока пусто: добавь симптомы — и сюда встанет вариант." : "Ещё вариант появится, когда хватит признаков.";
        return '<div class="h2-kbg-card pad"><div class="h2-kbg-t"><b>· · ·</b></div><div class="h2-kbg-l">' + tip + '</div></div>';
    }

    function kbGroupHtml(title, list, kindLabel, top) {
        var h = [], i;
        h.push('<div class="h2-kbg-col" data-kbcol="' + (kindLabel === "mind" ? "mind" : "body") + '">');
        h.push('<div class="h2-kbg-h' + (kindLabel === "mind" ? " mind" : "") + '">' + esc(title) + '</div>');
        if (!list.length) {
            h.push('<div class="h2-kbg-empty">Малоприятный вариант из этой группы сейчас не набирается. Это тоже ответ: ищите в другой группе.</div>');
        }
        for (i = 0; i < list.length; i++) h.push(kbGroupCardHtml(list[i], top && i === 0));
        for (var pad = list.length; pad < KB_GROUP_SHOW; pad++) {
            h.push(kbGroupPadHtml(pad));
        }
        h.push('</div>');
        return h.join("");
    }

    function kbGroupsHtml(phys, ment) {
        var h = [];
        h.push('<div class="h2-kbg-cols" id="kb-groups">');
        h.push(kbGroupHtml("ВОЗМОЖНЫЕ ФИЗИЧЕСКИЕ", arrOf(phys).slice(0, KB_GROUP_SHOW), "body", true));
        h.push(kbGroupHtml("ВОЗМОЖНЫЕ ПСИХОЛОГИЧЕСКИЕ", arrOf(ment).slice(0, KB_GROUP_SHOW), "mind", true));
        h.push('</div>');
        return h.join("");
    }

    function kbMiniHtml(g, tag) {
        if (!g) return "";
        return '<div class="h2-kbmini' + (g.urgent ? " urg" : "") + '">' +
            '<span class="t">' + esc(g.name) + '</span>' +
            '<span class="s">' + esc(tag) + '</span>' +
            '<span class="c">' + esc(kbWord(g.confidence)) + ', ' + esc(g.confidence) + '%</span>' +
            '<div class="h2-micro" style="margin-top:2px;">' + esc(g.about) + '</div>' +
            '</div>';
    }

    function kbBlock3Html(res) {
        var h = [], i;
        h.push('<div class="h2-card">');
        h.push(kbStepHead("03", "ЧТО ДЕЛАТЬ СЕЙЧАС", res ? "шаг за шагом" : "появится после разбора"));
        if (!res) {
            h.push('<div class="h2-empty">План на 3–5 пунктов появится после анализа.</div>');
        } else if (res.selfHarm) {
            h.push('<div class="h2-why">Сейчас важнее всего связаться с живым человеком: позвоните на 112 или на телефон доверия из красного блока выше.</div>');
        } else {
            var steps = arrOf(res.selfCare);
            if (!steps.length) h.push('<div class="h2-empty">Отдельных шагов нет — слушай тело и записывай симптомы.</div>');
            for (i = 0; i < steps.length; i++) {
                var key = "s" + i;
                h.push('<label class="h2-kbcheck' + (KB_UI.done[key] ? " on" : "") + '">' +
                    '<input type="checkbox" data-kbchk="' + key + '"' + (KB_UI.done[key] ? " checked" : "") + '>' +
                    '<span class="n">' + (i + 1) + '</span><span class="t">' + esc(steps[i]) + '</span></label>');
            }
            if (res.seeDoctor) h.push('<div class="h2-kbdoctor"><b>К ВРАЧУ:</b> ' + esc(res.seeDoctor) + '</div>');
        }
        h.push('</div>');
        return h.join("");
    }

    function kbBlock4Html(res) {
        var h = [], st = normalizeState(getState()), recs = st.symptoms, i;
        h.push('<div class="h2-card">');
        h.push(kbStepHead("04", "ИСТОРИЯ И ПОВТОРЫ", recs.length ? "записей: " + recs.length : "пока пусто"));
        if (!recs.length) {
            h.push('<div class="h2-empty">Как появится первая запись — здесь будет история и то, что повторяется.</div>');
        } else {
            var reps = null;
            try { reps = kbRepeatIndex(recs); } catch (e) { reps = null; }
            if (reps) {
                var keys = [], k;
                for (k in reps) if (Object.prototype.hasOwnProperty.call(reps, k)) keys.push(k);
                keys.sort(function (a, b) { return reps[b].count - reps[a].count; });
                if (keys.length) {
                    h.push('<div class="h2-micro" style="color:var(--amber-dim);margin-bottom:4px;">ПОВТОРЯЕТСЯ ЧАЩЕ ВСЕГО</div>');
                    for (i = 0; i < keys.length && i < 6; i++) {
                        h.push('<div class="h2-kbrep-row"><span class="n">' + esc(symName(keys[i])) + '</span>' +
                            '<span class="c">' + esc(reps[keys[i]].count) + ' ' + esc(pluralRu(reps[keys[i]].count, "раз", "раза", "раз")) + '</span></div>');
                    }
                }
            }
            h.push('<div class="h2-micro" style="color:var(--amber-dim);margin:8px 0 4px;">ПОСЛЕДНИЕ ЗАПИСИ</div>');
            for (i = 0; i < recs.length && i < 8; i++) {
                var r = recs[i], names = [];
                for (var j = 0; j < r.items.length && j < 6; j++) names.push(symName(r.items[j].sid));
                h.push('<div class="h2-kbrep-row"><span class="n">' + esc(fmtDay(r.date)) + '</span>' +
                    '<span class="c">' + esc(names.join(", ")) + (r.temp != null ? " · t " + esc(formatTemp(r.temp)) : "") + '</span></div>');
            }
        }
        h.push('</div>');
        return h.join("");
    }

    function kbDisclaimHtml() {
        var h = [];
        h.push('<div class="h2-disc">');
        h.push('<div class="h2-disc-t">ЭТО НЕ ДИАГНОЗ</div>');
        h.push('<div class="h2-disc-w">Подсказка, к какому врачу идти и о чём спросить. Диагноз ставит врач. Справочная информация, а не медицинская консультация.</div>');
        h.push('</div>');
        return h.join("");
    }

    var H2_TAB = { DATA: "DATA", SLEEP: "SLEEP", STATE: "STATE", HISTORY: "HISTORY" };
    var H2_TABS = [
        {
            id: "DATA", name: "ДАННЫЕ", line: "ВЕС · ВОДА · ШАГИ",
            icon: '<svg class="h2-hr h2-hr-heart" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">' +
                '<path d="M18 30S5.5 21.6 5.5 13.9C5.5 9.6 8.9 6.3 13 6.3c2.2 0 4.1 1 5 2.6.9-1.6 2.8-2.6 5-2.6 4.1 0 7.5 3.3 7.5 7.6C30.5 21.6 18 30 18 30z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' +
                '<path d="M8 27h5l2.4-7 3.1 11 3.2-15 2.8 11H28" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>' +
                '</svg>'
        },
        {
            id: "SLEEP", name: "СОН И ДАВЛЕНИЕ", line: "СОН · 120/80 · ПУЛЬС",
            icon: '<svg class="h2-hr" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">' +
                '<path class="h2-hr-moon" d="M24.5 6.5a11 11 0 1 0 5.4 16.2A10 10 0 0 1 24.5 6.5z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>' +
                '<g class="h2-hr-zzz" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">' +
                '<path d="M25 10.5h3.4l-3.4 3.6h3.4"/><path d="M27.5 17h2.6l-2.6 2.8h2.6"/><path d="M25.5 22.5h2.2l-2.2 2.2h2.2"/></g>' +
                '</svg>'
        },
        {
            id: "STATE", name: "СОСТОЯНИЕ", line: "ОПРОСНИК",
            icon: '<svg class="h2-hr" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">' +
                '<g class="h2-hr-brain"><path d="M17.5 8.5c-2.6-1.5-6-.4-6.2 3.1-2.6.6-3.6 4.4-1.4 6.1-1.6 2.3.5 5.6 3.2 5.4.4 2.6 3.6 3.8 5.5 1.8l.1-.1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
                '<path d="M18.5 8.5c2.6-1.5 6-.4 6.2 3.1 2.6.6 3.6 4.4 1.4 6.1 1.6 2.3-.5 5.6-3.2 5.4-.4 2.6-3.6 3.8-5.5 1.8l-.1-.1" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
                '<path d="M18 8.5v18" fill="none" stroke="currentColor" stroke-width="1.2"/></g>' +
                '<g class="h2-hr-nodes" fill="currentColor"><circle cx="13.5" cy="13" r="1.5"/><circle cx="22.5" cy="13.5" r="1.3"/><circle cx="14" cy="21" r="1.2"/><circle cx="22" cy="20.5" r="1.5"/></g>' +
                '</svg>'
        },
        {
            id: "HISTORY", name: "ИСТОРИЯ", line: "ЖУРНАЛ ЗАПИСЕЙ",
            icon: '<svg class="h2-hr" width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">' +
                '<g class="h2-hr-roll"><circle cx="18" cy="15" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="18" cy="15" r="2.6" fill="none" stroke="currentColor" stroke-width="1.3"/></g>' +
                '<g class="h2-hr-lines" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">' +
                '<path d="M7.5 25.5h21"/><path d="M10 29h16"/><path d="M13 32h10"/></g>' +
                '</svg>'
        }
    ];

    function h2TabNormalize(v) {
        var t = String(v == null ? "" : v).toUpperCase();
        if (t === "DATA" || t === "SLEEP" || t === "STATE" || t === "HISTORY") return t;
        return "";
    }

    function h2ReadStateRoot() {
        try {
            if (typeof window.state === "object" && window.state) return window.state;
        } catch (e) {}
        try {
            var root = readRoot();
            if (objOf(root) && typeof root === "object" && !Array.isArray(root)) return root;
        } catch (e2) {}
        return null;
    }

    function h2GetUiTab() {
        var root = h2ReadStateRoot(), mod, t;
        if (root) {
            mod = objOf(root.modules);
            if (objOf(mod.health2)) {
                t = h2TabNormalize(objOf(mod.health2).uiTab);
                if (t) {
                    UI.htab = t;
                    return t;
                }
                return H2_TAB.DATA;
            }
        }
        t = h2TabNormalize(UI.htab);
        return t || H2_TAB.DATA;
    }

    function h2SetUiTab(tab) {
        var t = h2TabNormalize(tab) || H2_TAB.DATA;
        var root = h2ReadStateRoot(), mod;
        UI.htab = t;
        if (root && typeof root === "object") {
            if (!root.modules || typeof root.modules !== "object" || Array.isArray(root.modules)) root.modules = {};
            mod = root.modules;
            if (!mod.health2 || typeof mod.health2 !== "object" || Array.isArray(mod.health2)) mod.health2 = { ver: STATE_VERSION };
            mod.health2.uiTab = t;
            try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        }
        return t;
    }

    function h2TileHtml(def, cur) {
        return '<button type="button" class="h2-tab' + (def.id === cur ? " on" : "") + '" data-act="htab" data-tab="' +
            esc(def.id) + '" aria-pressed="' + (def.id === cur ? "true" : "false") + '">' +
            def.icon + '<span class="h2-tab-n">' + esc(def.id) + '</span>' +
            '<span class="h2-tab-l">' + esc(def.name) + '</span>' +
            '<span class="h2-tab-d">' + esc(def.line) + '</span></button>';
    }

    function h2TabsHtml() {
        var cur = h2GetUiTab(), h = [], i;
        h.push('<div class="h2-card h2-hub">');
        h.push('<div class="h2-head"><span class="h2-title">ЗДОРОВЬЕ</span><span class="h2-sub">' + SYMPTOMS.length +
            ' СИМПТОМОВ</span></div>');
        h.push('<div class="h2-privacy">Данные хранятся на устройстве. Никуда не отправляются.</div>');
        h.push('<div class="h2-tabs" role="tablist">');
        for (i = 0; i < H2_TABS.length; i++) h.push(h2TileHtml(H2_TABS[i], cur));
        h.push('</div>');
        h.push('</div>');
        return h.join("");
    }

    function kbHtml() {
        var res = KB_UI.result;
        var h = [];
        h.push('<div class="h2-card h2-kbhead h2-kbinner">');
        h.push('<div class="h2-head"><span class="h2-title">ЗДОРОВЬЕ · РАЗБОР СИМПТОМОВ</span><span class="h2-sub">' +
            SYMPTOMS.length + ' СИМПТОМОВ</span></div>');
        h.push('<div class="h2-privacy">Данные хранятся на устройстве. Никуда не отправляются.</div>');
        h.push('</div>');
        h.push(kbDisclaimHtml());
        h.push(kbBlock1Html());
        h.push(kbBlock2Html(res));
        h.push(kbBlock3Html(res));
        if (res && !res.selfHarm && res.hasAnyAnswer === false) h.push("");
        h.push(kbBlock4Html(res));
        return h.join("");
    }

    function kbRunNow() {
        var input = {
            symptoms: kbSelList(),
            temp: KB_UI.temp === "" ? null : num(KB_UI.temp, null),
            memo: KB_UI.memo,
            duration: KB_UI.duration
        };
        var root = objOf(readRoot());
        var profile = objOf(root.health);
        var st = getState();
        var res = null;
        try { res = kbAnalyze(input, st.symptoms, profile); }
        catch (e) {
            try { if (window.console && window.console.warn) window.console.warn("[health2] kbAnalyze", e); } catch (e2) {}
            res = { selfHarm: null, urgent: [], physical: [], mental: [], enough: false, needMore: true, needMoreText: "Разбор не построился. Попробуй ещё раз.", summary: "", selfCare: [], seeDoctor: "", disclaimer: KB_DISCLAIMER, lastRun: Date.now() };
        }
        res.lastRun = Date.now();
        KB_UI.result = res;
        KB_UI.done = {};
        KB_UI.kind = "all";
        UI.lastAnalysis = res;
        click(640);
        render();
        try {
            var panel = panelEl();
            var box = panel && panel.querySelector ? panel.querySelector("#kb-result") : null;
            if (box && typeof box.scrollIntoView === "function") box.scrollIntoView({ behavior: "smooth", block: "start" });
        } catch (e) {}
    }

/**
 * ЧАСТЬ 5: движок детекции состояний и выбор карточек.
 */
    var KB_CONDITIONS = [];
    var KB_SYMPTOM_BY_ID = {};
    var KB_SYM_GROUPS = KB_GROUP_IDS;
    var KB_DEFS = [];
    var KB_DUR_DAYS = { d1: 1, d3: 3, w1: 7, w2: 14, m1: 45 };
    var KB_REPEAT_DAYS = 14;
    var KB_REPEAT_MIN = 3;
    var KB_MAX_PHYS = 3;
    var KB_MAX_MENT = 3;
    var KB_GROUP_SHOW = 3;

    function kbBuildSymptoms() {
        var i, s;
        for (i = 0; i < SYMPTOMS.length; i++) {
            s = SYMPTOMS[i];
            KB_SYMPTOM_BY_ID[s.id] = s;
        }
    }

    var KB_PHONES = [
        { tel: "112", what: "Экстренные службы, если есть опасность для жизни" },
        { tel: "8-800-2000-122", what: "Детский телефон доверия, круглосуточно, бесплатно" },
        { tel: "8-800-100-49-94", what: "Психологическая помощь (Москва), круглосуточно" },
        { tel: "+7 495 989-50-50", what: "Психологическая помощь МЧС" }
    ];

    var KB_DISCLAIMER = "Это не диагноз. Это подсказка, к какому врачу идти и о чём спросить. Диагноз ставит врач.";

    var KB_TEXT_SUICIDE = [
        "не хочу жить", "не хочется жить", "нет смысла жить", "хочу умереть", "ложусь на рельсы",
        "покончить с собой", "покончить с жизнью", "суицид", "самоубийств", "самоповрежд",
        "причинить себе вред", "режу себя", "хочу исчезнуть", "не хочу больше жить", "устал жить",
        "нет сил жить", "хочу чтобы меня не было"
    ];

    var KB_TEXT_URGENT = [
        { sid: "txt_heart_pain", why: "В заметке описана боль в груди — это красный флаг для сердца." },
        { sid: "txt_left_arm", why: "Боль отдаёт в руку или челюсть — признак проблемы с сердцем." },
        { sid: "txt_stroke", why: "В заметке признаки инсульта: перекос лица, речь или слабость." },
        { sid: "txt_thunder", why: "Внезапная очень сильная головная боль — повод для скорой." },
        { sid: "txt_black_stool", why: "Чёрный стул — возможное желудочное кровотечение." },
        { sid: "txt_blood_vomit", why: "Кровь в рвоте — немедленно скорая." },
        { sid: "txt_no_urine", why: "Нет мочи — угроза для почек, нужна скорая." }
    ];

    var KB_TEXT_FEATURES = [
        { id: "txt_heart_pain", name: "боль в груди", terms: ["боль в груди", "за грудиной", "давит в груди", "сжимает в груди", "болит сердце"] },
        { id: "txt_left_arm", name: "боль в левой руке", terms: ["в левую руку", "в левую руку", "отдает в руку", "в челюсть"] },
        { id: "txt_stroke", name: "признаки инсульта", terms: ["перекос", "онемение половины", "не разборчива речь", "не понимает слова"] },
        { id: "txt_thunder", name: "удар в голову", terms: ["как удар", "внезапно очень сильная", "самая сильная в жизни"] },
        { id: "txt_black_stool", name: "чёрный стул", terms: ["черный стул", "черный кал", "мелена"] },
        { id: "txt_blood_vomit", name: "кровь в рвоте", terms: ["кровь в рвоте", "рвота кровью", "рвота с кровью"] },
        { id: "txt_no_urine", name: "нет мочи", terms: ["нет мочи", "не могу пописать", "за сутки не"] },
        { id: "txt_fever", name: "жар", terms: ["температур", "жар", "ломает"] },
        { id: "txt_heartburn", name: "изжога", terms: ["изжог", "жжение за грудиной", "кисло во рту"] },
        { id: "txt_headache", name: "головная боль", terms: ["болит голова", "голова болит", "мигрень"] },
        { id: "txt_back", name: "боль в спине", terms: ["поясниц", "болит спина", "не разогнуться"] },
        { id: "txt_belly", name: "боль в животе", terms: ["болит живот", "живот болит", "режет живот"] },
        { id: "txt_cough", name: "кашель", terms: ["кашел", "кашляю"] },
        { id: "txt_throat", name: "горло", terms: ["горло", "глотать бол"] },
        { id: "txt_rash", name: "высыпания", terms: ["сыпь", "высыпан", "чешется кожа"] },
        { id: "txt_dizzy", name: "головокружение", terms: ["кружит", "голова кругом", "теряю равновесие"] },
        { id: "txt_weak", name: "слабость", terms: ["слабост", "нет сил", "упадок сил"] },
        { id: "txt_tired", name: "усталость", terms: ["устал", "вымотан", "выгорел"] },
        { id: "txt_anxiety", name: "тревога", terms: ["тревог", "переживаю", "накручиваю"] },
        { id: "txt_sad", name: "тоска", terms: ["тоска", "грустно", "плохо на душе", "ничего не радует"] },
        { id: "txt_insomnia", name: "плохой сон", terms: ["не могу уснуть", "плохо сплю", "не сплю"] },
        { id: "txt_panic", name: "паника", terms: ["паник", "страшно", "паническая атака"] },
        { id: "txt_alcohol", name: "алкоголь", terms: ["алкогол", "похмел", "пью", "выпиваю"] },
        { id: "txt_nicotine", name: "курение", terms: ["курю", "сигарет", "вейп", "никотин"] },
        { id: "txt_cravings", name: "тяга", terms: ["тянет", "зависим", "не могу остановиться"] },
        { id: "txt_pregnancy", name: "беременность", terms: ["беременн", "задержка", "тест показал"] }
    ];

    function kbTextId(t) {
        return "txt_" + String(t).replace(/\s+/g, "_");
    }

    function kbTextsIn(memo) {
        var out = [], m = normSearch(memo), i, j, f;
        if (!m) return out;
        for (i = 0; i < KB_TEXT_FEATURES.length; i++) {
            f = KB_TEXT_FEATURES[i];
            for (j = 0; j < f.terms.length; j++) {
                if (m.indexOf(normSearch(f.terms[j])) >= 0) { out.push(f); break; }
            }
        }
        return out;
    }

    function kbParseSigns(signsStr) {
        var out = {}, must = [], parts = String(signsStr || "").split(","), i, p;
        for (i = 0; i < parts.length; i++) {
            p = parts[i].trim();
            if (!p) continue;
            var w = 1, isMust = false;
            if (p.indexOf("!") >= 0) { isMust = true; p = p.replace(/!/g, ""); }
            var star = p.indexOf("*");
            if (star > 0) { w = num(p.slice(star + 1), 1); p = p.slice(0, star); }
            p = p.trim();
            if (!/^[a-z][a-z0-9_]*$/.test(p)) continue;
            if (!(w >= 0)) w = 1;
            if (w > 1.8) w = 1.8;
            out[p] = w;
            if (isMust) must.push(p);
        }
        return { signs: out, must: must };
    }

    function kbParseCompat(compatStr) {
        var out = { red: [], tempMin: null, tempMax: null, ageMax: null, ageMin: null, sex: "", dur: "" };
        var parts = String(compatStr || "").split(","), i, p;
        for (i = 0; i < parts.length; i++) {
            p = parts[i].trim();
            if (!p) continue;
            if (/^age<[0-9]+$/.test(p)) { out.ageMax = parseInt(p.slice(4), 10); continue; }
            if (/^age>[0-9]+$/.test(p)) { out.ageMin = parseInt(p.slice(4), 10); continue; }
            if (/^temp>[0-9.]+$/.test(p)) { out.tempMin = num(p.slice(5), null); continue; }
            if (/^temp<[0-9.]+$/.test(p)) { out.tempMax = num(p.slice(5), null); continue; }
            if (p === "sex:f" || p === "sex:m") { out.sex = p.slice(4); continue; }
            if (p.indexOf("dur:") === 0) { out.dur = p.slice(4); continue; }
            if (/^[a-z][a-z0-9_]*$/.test(p)) out.red.push(p);
        }
        return out;
    }

    function kbCond(spec) {
        if (!Array.isArray(spec) || spec.length < 12) return null;
        var id = String(spec[0] || "");
        if (!/^[a-z][a-z0-9_]*$/.test(id)) return null;
        var name = String(spec[1] || "");
        if (!name) return null;
        var group = spec[2] === "mental" ? "mental" : "physical";
        var parsed = kbParseSigns(spec[7]);
        var compat = kbParseCompat(spec[8]);
        var c = {
            id: id,
            name: name,
            group: group,
            urgent: spec[3] === true,
            icp: String(spec[4] || ""),
            doctor: String(spec[5] || "терапевт"),
            about: String(spec[6] || ""),
            must: parsed.must,
            signs: parsed.signs,
            red: compat.red,
            tempMin: compat.tempMin,
            tempMax: compat.tempMax,
            ageMax: compat.ageMax,
            ageMin: compat.ageMin,
            sex: compat.sex,
            dur: compat.dur,
            advice: String(spec[9] || "").split("|").filter(function (x) { return x.trim() !== ""; }).slice(0, 5),
            danger: String(spec[10] || "").split("|").filter(function (x) { return x.trim() !== ""; }).slice(0, 4),
            never: String(spec[11] || "")
        };
        return c;
    }

    function kbEnsureConditions() {
        if (KB_CONDITIONS.length) return KB_CONDITIONS;
        var out = [], i, c;
        for (i = 0; i < KB_DEFS.length; i++) {
            c = kbCond(KB_DEFS[i]);
            if (c) out.push(c);
        }
        KB_CONDITIONS = out;
        return out;
    }

    function kbConditionList() {
        try { return kbEnsureConditions(); } catch (e) { return KB_CONDITIONS || []; }
    }

    function kbNormalizeInput(input) {
        var o = objOf(input), ids = [], i, s, lvl = {}, dur = {};
        var raw = arrOf(o.symptoms);
        for (i = 0; i < raw.length; i++) {
            s = raw[i];
            if (typeof s === "string") ids.push(s);
            else if (s && typeof s === "object" && s.sid) {
                ids.push(String(s.sid));
                if (s.level != null) lvl[s.sid] = intClamp(s.level, 1, 5, 3);
                if (s.duration) dur[s.sid] = String(s.duration);
            }
        }
        var t = null;
        if (o.temp != null && o.temp !== "") { var tn = num(o.temp, null); if (tn !== null && tn >= 30 && tn <= 45) t = tn; }
        return {
            ids: ids,
            has: function (sid) { return ids.indexOf(sid) >= 0; },
            levels: lvl,
            durations: dur,
            temp: t,
            memo: txt(o.memo, MAX_MEMO),
            duration: o.duration ? String(o.duration) : "",
            age: o.age != null ? num(o.age, null) : null,
            sex: o.sex === "m" || o.sex === "f" ? o.sex : ""
        };
    }

    function kbRepeatIndex(records) {
        var out = {}, i, j, k, r, it, edge = addDays(todayStr(), -(KB_REPEAT_DAYS - 1));
        var recs = arrOf(records);
        for (i = 0; i < recs.length; i++) {
            r = recs[i];
            if (!r || !r.date || r.date < edge) continue;
            for (j = 0; j < arrOf(r.items).length; j++) {
                it = r.items[j];
                if (!out[it.sid]) out[it.sid] = { count: 0, dates: {} };
                if (!out[it.sid].dates[r.date]) { out[it.sid].dates[r.date] = 1; out[it.sid].count++; }
            }
        }
        return out;
    }

    function kbRepeatLine(sid, idx) {
        var e = idx && idx[sid];
        if (!e || e.count < KB_REPEAT_MIN) return "";
        return symName(sid) + ": " + e.count + " " + pluralRu(e.count, "запись", "записи", "записей") + " за " + KB_REPEAT_DAYS + " дней";
    }

    function kbScore(c, inp, textIds, repIdx) {
        var i, sid, w, raw = 0, matched = [], missing = [], repeatLines = [];
        if (c.must.length) {
            for (i = 0; i < c.must.length; i++) if (!inp.has(c.must[i])) return null;
        }
        for (sid in c.signs) {
            if (!Object.prototype.hasOwnProperty.call(c.signs, sid)) continue;
            w = c.signs[sid];
            if (inp.has(sid)) {
                var lvl = inp.levels[sid] || 0;
                var mult = lvl >= 4 ? 1.15 : 1;
                raw += w * mult;
                matched.push(sid);
            } else if (textIds[sid]) {
                raw += w * 0.8;
                matched.push(sid);
            } else {
                missing.push(sid);
            }
        }
        if (repIdx) {
            for (i = 0; i < matched.length; i++) {
                var line = kbRepeatLine(matched[i], repIdx);
                if (line) raw += 0.6;
                if (line) repeatLines.push(line);
            }
        }
        var penalty = 0;
        if (c.tempMin != null && inp.temp != null && inp.temp < c.tempMin) penalty += 5;
        if (c.tempMax != null && inp.temp != null && inp.temp > c.tempMax) penalty += 5;
        if (c.ageMax != null && inp.age != null && inp.age > c.ageMax) penalty += 4;
        if (c.ageMin != null && inp.age != null && inp.age < c.ageMin) penalty += 4;
        if (c.sex && inp.sex && c.sex !== inp.sex) penalty += 6;
        var total = raw - penalty;
        if (total < 0) total = 0;
        var coverage = Object.keys(c.signs).length ? matched.length / Object.keys(c.signs).length : 0;
        if (coverage < 0.5) total *= 0.82;
        if (coverage < 0.34) total *= 0.7;
        return { cond: c, total: total, matched: matched, missing: missing, repeatLines: repeatLines, coverage: coverage };
    }

    function kbSuicidalCheck(inp) {
        if (inp.ids.indexOf("suicidal") >= 0 || inp.ids.indexOf("self_harm") >= 0) return { seen: true, bySymptom: true };
        var m = normSearch(inp.memo), i;
        for (i = 0; i < KB_TEXT_SUICIDE.length; i++) {
            if (m.indexOf(normSearch(KB_TEXT_SUICIDE[i])) >= 0) return { seen: true, byText: KB_TEXT_SUICIDE[i] };
        }
        return { seen: false };
    }

    function kbUrgentCheck(inp, textIds, conds) {
        var out = [], i, c, sid, d;
        for (i = 0; i < inp.ids.length; i++) if (DANGER_IDS[inp.ids[i]]) {
            out.push({ id: inp.ids[i], title: symName(inp.ids[i]), why: "Симптом-красный флаг: " + symName(inp.ids[i]) + "." });
        }
        for (var t = 0; t < KB_TEXT_URGENT.length; t++) {
            if (textIds[KB_TEXT_URGENT[t].sid]) out.push({ id: KB_TEXT_URGENT[t].sid, title: "заметка", why: KB_TEXT_URGENT[t].why });
        }
        if (inp.temp != null && inp.temp >= 39.5) {
            out.push({ id: "temp_high", title: "Высокая температура", why: "Температура " + String(inp.temp).replace(".", ",") + " °C — при плохом самочувствии нужен врач срочно." });
        }
        for (i = 0; i < out.length; i++) {
            for (var j = 0; j < out.length; j++) {
                if (i < j && out[i].id === out[j].id) { out.splice(j, 1); j = i; }
            }
        }
        return out;
    }

    function kbAnalyzeImpl(input, history, profile) {
        var inp = kbNormalizeInput(input);
        var prof = objOf(profile) || {};
        if (inp.age == null && prof.age != null) inp.age = num(prof.age, null);
        if (!inp.sex && (prof.sex === "m" || prof.sex === "f")) inp.sex = prof.sex;
        var textF = kbTextsIn(inp.memo), textIds = {}, tf = [];
        for (var ti = 0; ti < textF.length; ti++) { textIds[textF[ti].id] = 1; tf.push(textF[ti].name); }
        var repIdx = kbRepeatIndex(arrOf(history));
        var conds = kbEnsureConditions();
        var scored = [], i, s;
        for (i = 0; i < conds.length; i++) {
            var g = kbScore(conds[i], inp, textIds, repIdx);
            if (g && g.total > 0) scored.push(g);
        }
        var sod = kbSuicidalCheck(inp);
        var maxRaw = 0;
        for (i = 0; i < scored.length; i++) if (scored[i].total > maxRaw) maxRaw = scored[i].total;
        function toOut(g) {
            var conf = maxRaw > 0 ? Math.round(100 * g.total / maxRaw) : 0;
            if (conf > 95) conf = 95;
            if (conf < 10 && g.total > 0) conf = 10;
            return {
                id: g.cond.id, name: g.cond.name, group: g.cond.group, urgent: g.cond.urgent,
                cover: g.coverage, confidence: conf, word: kbWord(conf), matched: g.matched, missing: g.missing,
                about: g.cond.about, advice: kbNoMeds(g.cond.advice), danger: g.cond.danger,
                doctor: g.cond.doctor, icp: g.cond.icp, never: g.cond.never,
                repeatLines: g.repeatLines
            };
        }
        var phys = [], ment = [], allOut = [], mentLoose = [];
        for (i = 0; i < scored.length; i++) {
            var o = toOut(scored[i]);
            if (scored[i].cond.group === "mental") ment.push(o); else phys.push(o);
            if (g2ok(scored[i])) allOut.push(o);
            if (scored[i].cond.group === "mental" && g2ok(scored[i])) mentLoose.push(o);
        }
        function g2ok(g) {
            if (!g) return false;
            if (!g.matched || g.matched.length < 2) return false;
            if (g.cond.must && g.cond.must.length && !inp.has(g.cond.must[0])) return false;
            return true;
        }
        function byConf(a, b) {
            if (b.confidence !== a.confidence) return b.confidence - a.confidence;
            return (a.urgent ? -1 : 0) - (b.urgent ? 0 : 0);
        }
        allOut.sort(function (a, b) {
            if (b.cover !== a.cover) return b.cover - a.cover;
            return b.confidence - a.confidence;
        });
        if (phys.length < 2) {
            phys = [];
            for (i = 0; i < allOut.length && phys.length < 3; i++) if (allOut[i].group === "physical") phys.push(allOut[i]);
        }
        if (ment.length < 2) {
            ment = [];
            var pick = [];
            for (i = 0; i < allOut.length && pick.length < 3; i++) if (allOut[i].group === "mental") pick.push(allOut[i]);
            if (!pick.length && mentLoose.length) pick = mentLoose;
            ment = pick;
        }
        phys.sort(byConf);
        ment.sort(byConf);
        function byCoverage(a, b) {
            if (b.cover !== a.cover) return b.cover - a.cover;
            return b.confidence - a.confidence;
        }
        var tSort = scored.slice(0).sort(byCoverage);
        var mentFallback = [];
        for (i = 0; i < tSort.length; i++) if (tSort[i].cond.group === "mental") mentFallback.push(toOut(tSort[i]));
        if (!ment.length) ment = mentFallback;
        var urgent = kbUrgentCheck(inp, textIds, conds);
        var selfHarm = null;
        if (sod.seen) {
            selfHarm = {
                title: "ОСТАНОВИСЬ И ПОЗВОНИ",
                why: "В выбранных симптомах или заметке есть мысли о том, чтобы причинить себе вред. Такое состояние проходит, и помощь есть прямо сейчас — одним звонком.",
                phones: (function () {
                    if (typeof KB_PHONES === "undefined" || !KB_PHONES) return [];
                    var out = [], ph = KB_PHONES;
                    var keys = ["Экстренные службы", "Детский телефон доверия", "Психологическая помощь (Москва)", "МЧС"];
                    for (var i = 0; i < ph.length; i++) {
                        var p = ph[i];
                        if (typeof p === "string") return ph.slice();
                        out.push({ label: p.what || p.label || keys[i] || "Телефон", num: p.tel || p.num || p.phone || "" });
                    }
                    return out;
                })()
            };
        }
        var res = {
            selfHarm: selfHarm,
            urgent: selfHarm ? [] : urgent,
            physical: phys.slice(0, KB_MAX_PHYS),
            mental: ment.slice(0, KB_MAX_MENT),
            enough: (inp.ids.length >= 2 || (inp.ids.length >= 1 && inp.memo.length > 10)),
            needMore: false,
            needMoreText: "",
            text: tf,
            summary: "",
            selfCare: [],
            seeDoctor: "",
            disclaimer: KB_DISCLAIMER,
            input: { ids: inp.ids, temp: inp.temp, duration: inp.duration }
        };
        if (!res.enough) {
            res.needMore = true;
            res.needMoreText = "Отметьте хотя бы два-три симптома или опишите состояние словами — иначе угадывать нечестно.";
        }
        var top = null;
        if (res.physical.length) top = res.physical[0];
        if (res.mental.length && (!top || res.mental[0].confidence > top.confidence)) top = res.mental[0];
        if (top && res.enough && !selfHarm) {
            res.summary = top.group === "mental"
                ? "Больше всего похоже на психологическое состояние — «" + top.name + "». Тело тоже проверьте, если есть физические симптомы."
                : "Больше всего похоже на физическое состояние — «" + top.name + "».";
            res.selfCare = arrOf(top.advice).slice(0, 5);
            if (!res.selfCare.length) res.selfCare = ["Пейте воду и отдыхайте", "Запишите, как меняется состояние", "Если станет хуже — к врачу"];
            res.seeDoctor = top.doctor ? (DOCTOR_REC[top.doctor] ? DOCTOR_REC[top.doctor].who + " — " + DOCTOR_REC[top.doctor].hint : top.doctor) : "терапевт";
        } else if (!selfHarm && res.enough) {
            res.summary = "Уверенно назвать одно состояние не получается — картина ещё не сложилась. Это нормально.";
            res.selfCare = ["Запишите симптомы ещё раз вечером", "Отметьте температуру", "Если появится что-то пугающее — 112"];
            res.seeDoctor = "терапевт — если состояние не проходит за 2–3 дня";
        }
        return res;
    }

/**
 * ЧАСТЬ 6: общий разбор журнала (analyze), красные флаги, старые правила.
 */
    var RED_FLAGS = [
        { id: "temp_high", title: "Высокая температура", why: "Температура выше 39,5 с сильным недомоганием — повод для врача сегодня." },
        { id: "chest_dyspnea", title: "Боль в груди и одышка", why: "Боль в груди с одышкой или липким потом — признаки проблемы с сердцем. Звоните 112." },
        { id: "stroke", title: "Признаки инсульта", why: "Перекос лица, слабость с одной стороны или неразборчивая речь — 112 немедленно." },
        { id: "meningitis", title: "Боль + не согнуть шею", why: "Сильная головная боль с неподвижной шеей или сыпью — срочно к врачу." },
        { id: "thunderclap", title: "Внезапная сильнейшая головная боль", why: "Боль «как удар» за секунды — повод для скорой." },
        { id: "blood", title: "Кровь в рвоте, стуле или моче", why: "Кровь из ЖКТ или почек — скорую" },
        { id: "black_stool", title: "Чёрный стул", why: "Похоже на кровотечение в желудке — скорую" },
        { id: "no_urine", title: "Нет мочи", why: "Длительное отсутствие мочи угрожает почкам — 112" },
        { id: "confusion", title: "Спутанное сознание", why: "Спутанность на фоне болезни — к врачу срочно" },
        { id: "self_harm", title: "Мысли о вреде себе", why: "Не оставайтесь один — позвоните 112 или на телефон доверия" },
        { id: "temp_fever_2plus", title: "Температура дольше 2 суток", why: "Если температура держится дольше двух суток и не снижается — к врачу" }
    ];

    function hasBoth(ctx, pair) {
        return ctx.hasBoth ? ctx.hasBoth(pair) : false;
    }

    function redFlagList(ctx, st) {
        var out = [], i, f;
        for (i = 0; i < RED_FLAGS.length; i++) {
            f = RED_FLAGS[i];
            var hit = false;
            if (f.id === "temp_high") hit = ctx.consecutiveFever >= 1 && ctx.maxLevel >= 4;
            if (f.id === "chest_dyspnea") hit = ctx.has("chest_pain") && ctx.has("dyspnea");
            if (f.id === "stroke") hit = ctx.has("face_droop") || ctx.has("weak_side") || ctx.has("speech_loss");
            if (f.id === "meningitis") hit = ctx.has("headache") && ctx.has("neck_stiff");
            if (f.id === "thunderclap") hit = ctx.has("thunder_head");
            if (f.id === "blood") hit = ctx.has("blood_vomit") || ctx.has("blood_stool") || ctx.has("blood_urine");
            if (f.id === "black_stool") hit = ctx.has("black_stool");
            if (f.id === "no_urine") hit = ctx.has("no_urine");
            if (f.id === "confusion") hit = ctx.has("confusion") || ctx.has("unconscious");
            if (f.id === "self_harm") hit = ctx.has("self_harm") || ctx.has("suicidal");
            if (f.id === "temp_fever_2plus") hit = ctx.daysWithFever39 >= 2;
            if (hit) out.push({ id: f.id, title: f.title, why: f.why });
        }
        return out;
    }

    function buildContext(st) {
        var records = arrOf(st && st.symptoms);
        var map = {}, i, j;
        var scopeSet = {};
        for (i = 0; i < records.length; i++) {
            var r = records[i];
            if (!DATE_RE.test(String(r.date || ""))) continue;
            var age = daysBetween(todayStr(), r.date);
            if (age < 0 || age >= RULE_WINDOW_DAYS) continue;
            scopeSet[r.date] = 1;
            for (j = 0; j < arrOf(r.items).length; j++) {
                var it = r.items[j];
                if (!map[it.sid]) map[it.sid] = { sid: it.sid, days: 0, maxLevel: 0, firstDate: r.date, lastDate: r.date, dates: {} };
                var e = map[it.sid];
                if (!e.dates[r.date]) { e.dates[r.date] = 1; e.days++; }
                if (it.level > e.maxLevel) e.maxLevel = it.level;
                if (r.date < e.firstDate) e.firstDate = r.date;
                if (r.date > e.lastDate) e.lastDate = r.date;
            }
        }
        var has = function (sid) { return !!map[sid]; };
        var hasAny = function (list) {
            for (var k = 0; k < arrOf(list).length; k++) if (map[list[k]]) return true;
            return false;
        };
        var scope = [], keys = [];
        for (var k2 in scopeSet) if (Object.prototype.hasOwnProperty.call(scopeSet, k2)) keys.push(k2);
        for (i = 0; i < records.length; i++) if (scopeSet[records[i].date]) scope.push(records[i]);
        var maxDur = 0;
        for (var sid in map) if (Object.prototype.hasOwnProperty.call(map, sid) && map[sid].days > maxDur) maxDur = map[sid].days;
        var consecutiveFever = 0;
        for (var d = 0; d < 14; d++) {
            var day = addDays(todayStr(), -d), found = false;
            for (i = 0; i < scope.length; i++) {
                var rr = scope[i];
                if (rr.date !== day) continue;
                if (rr.temp != null && rr.temp >= 37.5) found = true;
                for (j = 0; j < arrOf(rr.items).length; j++) if (rr.items[j].sid === "fever" || rr.items[j].sid === "fever_high") found = true;
            }
            if (found) consecutiveFever++; else if (consecutiveFever > 0 && d > 0) break;
        }
        var daysWithFever39 = 0;
        for (i = 0; i < scope.length; i++) if (scope[i].temp != null && scope[i].temp >= 39) daysWithFever39++;
        var ctx = {
            today: todayStr(),
            records: records,
            scope: scope,
            map: map,
            has: has,
            hasAny: hasAny,
            hasBoth: function (pair) {
                var p = arrOf(pair);
                if (p.length < 2) return false;
                for (var m = 0; m < p.length; m++) if (p[m] && typeof p[m] === "object") return hasAny(p[m]);
                return has(p[0]) && has(p[1]);
            },
            count: keys.length,
            maxLevel: (function () { var mx = 0; for (var s2 in map) if (Object.prototype.hasOwnProperty.call(map, s2) && map[s2].maxLevel > mx) mx = map[s2].maxLevel; return mx; })(),
            maxDur: maxDur,
            daysWithFever39: daysWithFever39,
            consecutiveFever: consecutiveFever,
            totalRecords: records.length,
            daysWithRecords: keys.length,
            psySharpDecline: false,
            flags: []
        };
        return ctx;
    }

    function analyzeImpl(input) {
        var st = (input && Array.isArray(input.symptoms)) ? normalizeState(input) : normalizeState(getState());
        var ctx = buildContext(st);
        var kb = null;
        try { kb = kbAnalyze(input && typeof input === "object" ? input : {}, st.symptoms, objOf(readRoot().health)); }
        catch (e) { kb = null; }
        var res = {
            enough: false,
            records: st.symptoms.length,
            days: ctx.daysWithRecords,
            message: "",
            physical: [],
            psychological: [],
            mental: [],
            redFlags: redFlagList(ctx, st),
            flags: [],
            urgent: [],
            selfCare: [],
            seeDoctor: "",
            selfHarm: null,
            repeat: [],
            summary: "",
            disclaimer: KB_DISCLAIMER,
            needMore: false,
            scopeRecords: ctx.records,
            bodyEmptyHint: "",
            mindEmptyHint: ""
        };
        if (kb) {
            res.enough = !!kb.enough;
            res.needMore = !!kb.needMore;
            res.physical = arrOf(kb.physical);
            res.mental = arrOf(kb.mental);
            res.psychological = res.mental.map(function (x) { var y = {}; for (var k in x) if (Object.prototype.hasOwnProperty.call(x, k)) y[k] = x[k]; y.sys = "mind"; return y; });
            res.urgent = arrOf(kb.urgent);
            res.selfCare = arrOf(kb.selfCare);
            res.seeDoctor = String(kb.seeDoctor || "");
            res.selfHarm = kb.selfHarm || null;
            res.summary = String(kb.summary || "");
            res.message = String(kb.needMoreText || "");
            res.psychological.forEach(function (x) { x.sys = "mind"; });
            res.physical.forEach(function (x) { x.sys = "body"; });
        }
        UI.lastAnalysis = res;
        return res;
    }

    addMindRule(["gambling_psy", "Похоже на азартную зависимость", "control_bad", "spend_money"], ["guilt", "putting_off", "sleep_bad", "cravings_missing"], "нарколог", 30, 18,
        ["Запишите, сколько раз за неделю делали ставку", "Уберите приложения ставок на время", "Расскажите хотя бы одному человеку", "К наркологу или психологу"],
        "Азарт сильнее всего работает ночью и в одиночестве.");
    addMindRule(["internet_psy", "Похоже на зависимость от интернета и экрана", "gaming_hint", "sleep_bad"], ["putting_off", "attention_down", "irritable", "withdrawn"], "психотерапевт", 30, 18,
        ["Считайте часы экрана без обвинений", "Один час без телефона утром", "Телефон — не в кровати", "К психотерапевту"],
        "Полный отказ на день почти всегда заканчивается срывом.");
    addMindRule(["hypochondria_psy", "Похоже на чрезмерную тревогу о здоровье", "health_fear", "somatic_lot"], ["anxiety", "attention_down", "decide_hard", "bad_forecast"], "психотерапевт", 30, 20,
        ["Проверьте тело у врача один раз и поставьте паузу на новые проверки", "Заведите правило «тревога про тело — 20 минут, потом дело»", "Не гуглите симптомы вечером в одиночестве", "К психотерапевту"],
        "Постоянные перепроверки усиливают тревогу, а не уменьшают.");
    addMindRule(["paranoia_like", "Похоже на подозрительность, которая мешает жить", "fear_const", "withdrawn"], ["lonely", "sleep_short", "attention_down", "elevated_energy"], "психиатр", 14, 20,
        ["Запишите факты и что вы к ним добавили", "Спросите впечатление у человека, которому доверяете", "Не оставайтесь один на один с мыслями", "К психиатру"],
        "Навязчивые подозрения лечатся, это не «черта характера».");
    addMindRule(["dissociation_psy", "Похоже на ощущение оторванности от себя", "emptiness", "withdrawn"], ["flashbacks", "anxiety", "attention_down", "tension_body"], "психотерапевт", 14, 18,
        ["Назовите 5 предметов, 4 звука, 3 ощущения", "Вернитесь к обычному делу телом: умыться, пройтись", "Не за руль, пока не стало «как обычно»", "К психотерапевту"],
        "Ощущение «как во сне» проходит, но с ним нужно идти к специалисту.");
    addMindRule(["mixed_stress_body", "Похоже на стресс, который ушёл в тело", "tension_body", "stress_hint"], ["heart_psy", "stomach_psy", "sleep_bad", "irritable"], "психотерапевт", 14, 18,
        ["Дыхание 4 вдоха — 6 выдохов на 5 минут", "Одна прогулка в день", "Запишите, что было в день, когда болит", "К психотерапевту"],
        "Боль в теле от стресса — реальная, её не стоит терпеть молча.");

    /* KB_DEFS строится из RULES, чтобы физические и психологические
       состояния опирались на одну и ту же базу симптомов. */
    /* =================================================================
       База состояний для экрана «У МЕНЯ ПРОБЛЕМА» собирается ИЗ RULES.
       Один источник правды: каждое правило выше превращается в условие
       с теми же обязательными симптомами, текстовыми признаками и срочностью.
       ================================================================= */
    function kbDefsFromRules() {
        var out = [], i, r, spec, signs = [], j, sid, adv, dang, doc, title, urgent, note;
        for (i = 0; i < RULES.length; i++) {
            r = RULES[i];
            if (!r || !r.id) continue;
            if (r.sys !== "body" && r.sys !== "mind") continue;
            signs = [];
            for (j = 0; j < arrOf(r.core).length; j++) {
                sid = String(r.core[j]);
                if (!SID_RE.test(sid)) continue;
                signs.push(sid + "*" + (j === 0 ? "1.3!" : "1.1"));
            }
            if (!signs.length) continue;
            for (j = 0; j < arrOf(r.extra).length; j++) {
                sid = String(r.extra[j]);
                if (!SID_RE.test(sid)) continue;
                if (signs.join(",").indexOf(sid + "*") >= 0) continue;
                signs.push(sid + "*0.6");
            }
            title = String(r.title || r.id);
            note = String(r.note || "");
            doc = String(r.doctor || "терапевт");
            urgent = r.danger === true || r.id === "heart_attack_watch" || r.id === "stroke_watch" || r.id === "meningitis_watch" ||
                r.id === "appendicitis" || r.id === "ulcer_bleeding_watch" || r.id === "seizure_watch" || r.id === "psychosis_watch";
            adv = arrOf(r.steps).slice(0, 4).join("|");
            dang = urgent ? ("0:112:0|" + note) : ("0:58:0|" + note);
            spec = [
                r.id,
                title,
                r.sys === "mind" ? "mental" : "physical",
                urgent,
                "",
                doc,
                note ? title + ". " + note : title + ".",
                signs.join(", "),
                "",
                adv,
                dang,
                note
            ];
            out.push(spec);
        }
        return out;
    }

    (function () {
        var built = kbDefsFromRules(), i;
        for (i = 0; i < built.length; i++) KB_DEFS.push(built[i]);
    })();


/**
 * ЧАСТЬ 9: стили новой вкладки «Здоровье» (тёмный терминал, акцент var(--amber)).
 */
    function kbCss() {
        if (CSS_KB) return CSS_KB;
        var A = [
            '.h2-card{margin:0 0 10px;padding:11px 11px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg-panel);font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;color:var(--text)}',
            '.h2-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px}',
            '.h2-title{font-size:12px;letter-spacing:.12em;color:var(--amber)}',
            '.h2-sub{font-size:9px;letter-spacing:.08em;color:var(--ash)}',
            '.h2-privacy{font-size:9px;color:var(--ash-dim,#5b564d);line-height:1.4;margin-top:6px}',
            '.h2-micro{font-size:9px;letter-spacing:.06em;color:var(--ash)}',
            '.h2-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}',
            '.h2-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}',
            '.h2-btn{flex:1;min-height:38px;padding:8px 10px;border-radius:8px;border:1px solid var(--line-bright,#464035);background:transparent;color:var(--text);font-family:inherit;font-size:10px;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}',
            '.h2-btn:hover{border-color:var(--amber)}',
            '.h2-btn[disabled]{opacity:.45}',
            '.h2-btn-main{border-color:var(--amber);background:rgba(226,190,125,.12);color:var(--amber-bright,#f5dfb0)}',
            '.h2-btn-ghost{color:var(--ash)}',
            '.h2-btn-dangerline{border-color:#d96b43;color:#ffb59b}',
            '.h2-fld{display:flex;flex-direction:column;gap:4px;font-size:9px;letter-spacing:.08em;color:var(--ash);margin-top:8px}',
            '.h2-input{width:100%;box-sizing:border-box;padding:8px 9px;border-radius:8px;border:1px solid var(--line);background:var(--bg-panel-2,#151519);color:var(--text);font-family:inherit;font-size:11px}',
            '.h2-input:focus{outline:none;border-color:var(--amber)}',
            'textarea.h2-input{min-height:64px;resize:vertical}',
            '.h2-empty{padding:12px 8px;font-size:10px;color:var(--ash);text-align:center;line-height:1.5}',
            '.h2-groups,.h2-kb-groups,.h2-kb-chips,.h2-kb-syms{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '.h2-grp,.h2-chip-k{padding:5px 7px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ash);font-family:inherit;font-size:9px;cursor:pointer}',
            '.h2-grp.on,.h2-chip-k.on{border-color:var(--amber);color:var(--amber)}',
            '.h2-kb-groups{padding-bottom:2px}',
            '.h2-sympick,.h2-kb-syms{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;max-height:260px;overflow:auto}',
            '.h2-sym,.h2-sym2{padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--text);font-family:inherit;font-size:10px;cursor:pointer;line-height:1.3;text-align:left}',
            '.h2-sym.on,.h2-sym2.on{border-color:var(--amber);color:var(--amber-bright,#f5dfb0);background:rgba(226,190,125,.1)}',
            '.h2-sym.red,.h2-sym2.red{border-color:#5c3124}',
            '.h2-sym.mind,.h2-sym2.mind{color:#cfc6ff}',
            '.h2-sym.mind.on,.h2-sym2.mind.on{color:#efe9ff}',
            '.h2-kb-picked{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '.h2-picked{display:inline-flex;align-items:center;gap:4px;padding:4px 7px;border:1px solid var(--amber-dim,#7d6945);border-radius:6px;font-size:10px;color:var(--amber-bright,#f5dfb0);background:transparent;font-family:inherit;cursor:pointer}',
            '.h2-kb-run{width:100%;margin-top:12px;min-height:46px;font-size:12px;letter-spacing:.12em}',
            '.h2-kb-runhint{font-size:9px;color:var(--ash);text-align:center;margin-top:6px}',
            '.h2-kbhead .h2-title{font-size:13px}',
            '.h2-kbstate{margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--bg-panel-2,#151519);font-size:11px;line-height:1.5}',
            '.h2-step-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}',
            '.h2-step-n{width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--amber-dim,#7d6945);border-radius:50%;font-size:9px;color:var(--amber)}',
            '.h2-step-t{font-size:11px;letter-spacing:.1em;color:var(--amber)}',
            '.h2-step-s{font-size:9px;color:var(--ash)}',
            '.h2-kbsum{margin-top:8px;padding:8px 10px;border-left:2px solid var(--amber);font-size:11px;line-height:1.5;color:var(--text)}',
            '.h2-kb-pair{display:grid;grid-template-columns:1fr;gap:8px;margin-top:8px}',
            '.h2-kbcard{border:1px solid var(--line-bright,#464035);border-radius:10px;padding:10px;background:rgba(226,190,125,.04)}',
            '.h2-kbcard.urgent{border-color:#d96b43;background:rgba(217,107,67,.08)}',
            '.h2-kbcard.mental{border-color:#6f5fc4;background:rgba(111,95,196,.08)}',
            '.h2-kbcard-sys{font-size:9px;letter-spacing:.14em;color:var(--ash)}',
            '.h2-kbcard-name{font-size:13px;line-height:1.35;color:var(--amber-bright,#f5dfb0);margin-top:4px}',
            '.h2-kbcard.mental .h2-kbcard-name{color:#ded6ff}',
            '.h2-kbconf{margin-top:6px;font-size:10px;display:flex;gap:8px;align-items:baseline}',
            '.h2-kbconf .w{letter-spacing:.06em}',
            '.h2-kbconf .p{color:var(--ash);font-size:9px}',
            '.h2-bars{display:inline-flex;gap:2px;margin-left:5px}',
            '.h2-bars i{display:inline-block;width:3px;height:8px;background:var(--line-bright,#464035)}',
            '.h2-bars i.on{background:var(--amber)}',
            '.h2-why{margin-top:6px;font-size:10px;line-height:1.5;color:var(--text);opacity:.9}',
            '.h2-kbmeta{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;font-size:9px;color:var(--ash);letter-spacing:.05em}',
            '.h2-do{margin-top:6px;font-size:10px;line-height:1.5}',
            '.h2-do ol{margin:4px 0 0 16px;padding:0}',
            '.h2-do li{margin:2px 0}',
            '.h2-doctor{margin-top:6px;font-size:9px;letter-spacing:.04em;color:var(--ash)}',
            '.h2-note{margin-top:6px;font-size:9px;line-height:1.5;color:var(--ash)}',
            '.h2-kbmini{margin-top:10px;display:flex;flex-direction:column;gap:6px}',
            '.h2-kbmini-row{border:1px solid var(--line);border-radius:8px;padding:7px 9px;cursor:pointer}',
            '.h2-kbmini-row .k{font-size:11px;color:var(--text)}',
            '.h2-kbmini-row .s{font-size:9px;color:var(--ash);margin-top:2px}',
            '.h2-sos{border:2px solid #d96b43;border-radius:10px;padding:12px;margin-top:8px;background:rgba(217,107,67,.12)}',
            '.h2-sos-t{font-size:12px;letter-spacing:.06em;color:#ffb59b;line-height:1.4}',
            '.h2-sos-w{font-size:11px;line-height:1.5;margin-top:6px;color:var(--text)}',
            '.h2-sos-num{font-size:26px;letter-spacing:.1em;margin-top:8px;color:var(--amber-bright,#f5dfb0)}',
            '.h2-sos-ph{margin-top:8px;display:flex;flex-direction:column;gap:4px;font-size:10px}',
            '.h2-sos-row{display:flex;justify-content:space-between;gap:8px;padding:5px 6px;border:1px solid rgba(217,107,67,.4);border-radius:6px}',
            '.h2-sos-row b{color:var(--amber-bright,#f5dfb0)}',
            '.h2-kburgen{border:1px solid #d96b43;border-radius:10px;padding:10px;background:rgba(217,107,67,.1);margin-top:8px}',
            '.h2-kburgen-t{font-size:11px;letter-spacing:.1em;color:#ffb59b}',
            '.h2-kburgen .w{font-size:10px;line-height:1.5;margin-top:4px}',
            '.h2-kbcheck{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px dashed var(--line);cursor:pointer}',
            '.h2-kbcheck:last-child{border-bottom:none}',
            '.h2-kbcheck input{margin-top:2px;accent-color:#e2be7d}',
            '.h2-kbcheck .n{font-size:10px;color:var(--ash);min-width:14px}',
            '.h2-kbcheck .t{font-size:11px;line-height:1.45}',
            '.h2-kbcheck.on .t{color:var(--ash);text-decoration:line-through}',
            '.h2-kbrep{margin-top:8px;display:flex;flex-direction:column;gap:4px}',
            '.h2-kbrep-row{display:flex;justify-content:space-between;gap:8px;font-size:10px;padding:4px 0;border-bottom:1px dashed var(--line)}',
            '.h2-kbrep-row .n{color:var(--text)}',
            '.h2-kbrep-row .c{color:var(--amber)}',
            '.h2-kbrep-row .r{color:#ffb59b}',
            '.h2-entry{position:relative;border:1px solid var(--line);border-radius:8px;padding:8px 9px;margin-top:8px}',
            '.h2-entry-top{display:flex;justify-content:space-between;font-size:9px;color:var(--ash)}',
            '.h2-entry-items{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}',
            '.h2-entry-temp{color:var(--amber)}',
            '.h2-tag{display:inline-flex;align-items:center;gap:3px;padding:3px 6px;border:1px solid var(--line-bright,#464035);border-radius:5px;font-size:9px}',
            '.h2-tag.danger{border-color:#d96b43;color:#ffb59b}',
            '.h2-memo{margin-top:6px;font-size:10px;line-height:1.45;color:var(--ash);white-space:pre-wrap;word-break:break-word}',
            '.h2-del{position:absolute;top:6px;right:6px;border:none;background:transparent;color:var(--ash);font-size:11px;cursor:pointer}',
            '.h2-selected{margin-top:10px;border-top:1px dashed var(--line);padding-top:8px}',
            '.h2-pickrow{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:10px}',
            '.h2-pickrow .nm{flex:1}',
            '.h2-pickrow .h2-input{width:auto;min-width:52px;padding:5px 6px;font-size:10px}',
            '.h2-pickrow .rm{border:none;background:transparent;color:#d96b43;font-size:12px;cursor:pointer}',
            '.h2-flag{border:2px solid #d96b43;border-radius:10px;padding:10px;margin:0 0 10px;background:rgba(217,107,67,.12);font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2-flag.soft{border-width:1px;background:rgba(217,107,67,.07)}',
            '.h2-flag .t{font-size:11px;letter-spacing:.1em;color:#ffb59b}',
            '.h2-flag .w{font-size:10px;line-height:1.5;margin-top:4px}',
            '.h2-flag .sos{font-size:22px;letter-spacing:.1em;color:var(--amber-bright,#f5dfb0);margin-top:6px}',
            '.h2-flag .tel{font-size:10px;color:var(--text)}',
            '.h2-find{border:1px solid var(--line);border-radius:8px;padding:8px 9px;margin-top:8px}',
            '.h2-find-h{display:flex;justify-content:space-between;gap:8px;align-items:baseline}',
            '.h2-find-t{font-size:12px;color:var(--amber-bright,#f5dfb0)}',
            '.h2-conf{font-size:10px;color:var(--ash)}',
            '.h2-stat-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:8px}',
            '.h2-stat{border:1px solid var(--line);border-radius:8px;padding:8px;text-align:center}',
            '.h2-stat .v{font-size:15px;color:var(--amber)}',
            '.h2-stat .k{font-size:8px;letter-spacing:.08em;color:var(--ash);margin-top:2px}',
            '.h2-repeat-row{display:flex;justify-content:space-between;gap:8px;font-size:10px;padding:4px 0;border-bottom:1px dashed var(--line)}',
            '.h2-repeat-row .n{color:var(--text)}',
            '.h2-repeat-row .d{color:var(--ash)}',
            '.h2-disc{border-top:1px solid var(--line);margin-top:10px;padding-top:8px;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2-disc-t{font-size:9px;letter-spacing:.12em;color:var(--amber)}',
            '.h2-disc-w{font-size:10px;line-height:1.5;color:var(--ash);margin-top:3px}',
            '.h2-emerg{position:fixed;inset:0;z-index:90;background:rgba(5,5,7,.97);display:flex;flex-direction:column;justify-content:center;padding:24px;text-align:center;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2-emerg-t{font-size:12px;letter-spacing:.14em;color:#ffb59b}',
            '.h2-emerg-n{font-size:56px;letter-spacing:.08em;color:var(--amber-bright,#f5dfb0);margin:10px 0}',
            '.h2-emerg-w{font-size:11px;line-height:1.5;color:var(--text)}',
            '.h2-emerg-ph{margin:12px 0;display:flex;flex-direction:column;gap:6px;font-size:11px}',
            '.h2-emerg-ph div{display:flex;justify-content:space-between;gap:10px;border:1px solid var(--line-bright,#464035);border-radius:6px;padding:6px 8px}',
            '.h2-legacy{margin-top:14px;padding-top:10px;border-top:1px solid var(--line)}',
            '@media (min-width:480px){.h2-kb-pair{grid-template-columns:1fr 1fr}}',
            '.h2-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}',
            '@media (min-width:480px){.h2-tabs{grid-template-columns:repeat(4,minmax(0,1fr))}}',
            '.h2-tab{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:10px 9px;border:1px solid var(--line);border-radius:10px;background:var(--bg-panel);color:var(--ash);font-family:inherit;cursor:pointer;text-align:left;transition:border-color .18s ease,background .18s ease,color .18s ease,transform .18s ease}',
            '.h2-tab:hover{border-color:var(--amber-dim,#7d6945);color:var(--text)}',
            '.h2-tab.on{border-color:var(--amber);color:var(--amber-bright,#f5dfb0);background:rgba(226,190,125,.08)}',
            '.h2-tab svg{display:block}',
            '.h2-tab-n{font-size:8px;letter-spacing:.14em;color:var(--ash-dim,#5b564d)}',
            '.h2-tab-l{font-size:10px;letter-spacing:.1em;line-height:1.25;text-transform:uppercase}',
            '.h2-tab-d{font-size:8px;line-height:1.4;color:var(--ash)}',
            '.h2-tab.on .h2-tab-n{color:var(--amber-dim,#7d6945)}',
            '.h2-hr-heart{animation:h2Heart 2.8s ease-in-out infinite;transform-origin:60px 34px}',
            '.h2-hr-ecg{stroke-dasharray:260;stroke-dashoffset:260;animation:h2Ecg 3.2s ease-in-out infinite}',
            '.h2-hr-moon{animation:h2Moon 5s ease-in-out infinite}',
            '.h2-hr-zzz path{animation:h2Zzz 2.4s ease-in-out infinite}',
            '.h2-hr-zzz path:nth-child(2){animation-delay:.4s}',
            '.h2-hr-zzz path:nth-child(3){animation-delay:.8s}',
            '.h2-hr-brain{animation:h2Brain 4.6s ease-in-out infinite;transform-origin:60px 32px}',
            '.h2-hr-nodes circle{animation:h2Node 3.4s ease-in-out infinite}',
            '.h2-hr-nodes circle:nth-child(2){animation-delay:.5s}',
            '.h2-hr-nodes circle:nth-child(3){animation-delay:1s}',
            '.h2-hr-nodes circle:nth-child(4){animation-delay:1.5s}',
            '.h2-hr-roll{animation:h2Roll 4s ease-in-out infinite;transform-origin:60px 32px}',
            '.h2-hr-lines path{animation:h2Line 2.6s ease-in-out infinite}',
            '.h2-hr-lines path:nth-child(2){animation-delay:.3s}',
            '.h2-hr-lines path:nth-child(3){animation-delay:.6s}',
            '.h2-tiles-deco{position:relative;pointer-events:none}',
            '@keyframes h2Heart{0%,100%{transform:scale(1)}7%{transform:scale(1.09)}14%{transform:scale(1)}21%{transform:scale(1.05)}28%{transform:scale(1)}}',
            '@keyframes h2Ecg{0%{stroke-dashoffset:260}42%{stroke-dashoffset:0}84%{stroke-dashoffset:0}100%{stroke-dashoffset:0}}',
            '@keyframes h2Moon{0%,100%{transform:rotate(0deg) translateX(0)}50%{transform:rotate(-6deg) translateX(1px)}}',
            '@keyframes h2Zzz{0%,100%{opacity:.25}50%{opacity:1}}',
            '@keyframes h2Brain{0%,100%{transform:scale(.98)}50%{transform:scale(1.03)}}',
            '@keyframes h2Node{0%,100%{opacity:.3}50%{opacity:1}}',
            '@keyframes h2Roll{0%,100%{transform:rotate(-24deg)}50%{transform:rotate(24deg)}}',
            '@keyframes h2Line{0%,100%{opacity:.2;transform:translateY(0)}50%{opacity:1;transform:translateY(-2px)}}',
            '@media (prefers-reduced-motion:reduce){.h2-hr-heart,.h2-hr-ecg,.h2-hr-moon,.h2-hr-zzz path,.h2-hr-brain,.h2-hr-nodes circle,.h2-hr-roll,.h2-hr-lines path{animation:none}.h2-hr-ecg{stroke-dashoffset:0}}',
            '.h2-kbg,.h2-kbg-cols{display:grid;grid-template-columns:1fr;gap:8px;margin-top:6px}', '.h2-kbg-col{min-width:0}',
            '@media (min-width:560px){.h2-kbg{grid-template-columns:1fr 1fr}}',
            '.h2-kbg-h{font-size:10px;letter-spacing:.12em;color:var(--amber-dim,#7d6945);margin-bottom:6px}',
            '.h2-kbg-h.mind{color:#a99ef0}',
            '.h2-kbg-card{border:1px solid var(--line);border-radius:9px;padding:9px;background:var(--bg-panel)}',
            '.h2-kbg-card.urg{border-color:#5c3124}',
            '.h2-kbg-card.top{border-color:var(--line-bright,#464035);background:rgba(226,190,125,.05)}',
            '.h2-kbg-t{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:11px;line-height:1.35;color:var(--text)}',
            '.h2-kbg-t b{color:var(--amber-bright,#f5dfb0);font-weight:600}',
            '.h2-kbg-w{font-size:9px;letter-spacing:.06em;color:var(--amber-dim,#7d6945);white-space:nowrap}',
            '.h2-kbg-w.hi{color:var(--amber-bright,#f5dfb0)}',
            '.h2-kbg-l{font-size:9px;line-height:1.55;margin-top:5px;color:var(--ash)}',
            '.h2-kbg-l b{color:var(--text);font-weight:600}',
            '.h2-kbg-now{border-left:2px solid var(--amber);padding-left:7px;color:var(--text)}',
            '.h2-kbg-empty{font-size:9px;line-height:1.5;color:var(--ash);padding:8px 0}',
            '.h2-hero{padding-bottom:10px}',
            '.h2-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:10px}',
            '.h2-sum-c{border:1px solid var(--line);border-radius:9px;padding:9px 4px 8px;background:var(--bg-panel-2,#151519);text-align:center;min-width:0}',
            '.h2-sum-c .v{font-size:16px;line-height:1.15;color:var(--amber-bright,#f5dfb0);white-space:nowrap}',
            '.h2-sum-c .v .u{font-size:9px;color:var(--ash);margin-left:2px}',
            '.h2-sum-c .k{font-size:8px;letter-spacing:.1em;color:var(--ash);margin-top:5px}',
            '.h2-sum-c .s{font-size:8px;line-height:1.3;color:var(--ash-dim,#5b564d);margin-top:2px}',
            '.h2-sumfoot{display:flex;align-items:center;gap:10px;margin-top:10px}',
            '.h2-sumfoot .h2-btn{flex:0 0 auto;min-height:34px;padding:7px 14px;font-size:9px;letter-spacing:.1em}',
            '.h2-sumfoot .h2-micro{flex:1;line-height:1.4}',
            '.h2-sec{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px}',
            '.h2-mini{position:relative;border:1px solid var(--line);border-radius:9px;padding:8px 7px 7px;background:var(--bg-panel-2,#151519);min-width:0}',
            '.h2-mini-tap{cursor:pointer}',
            '.h2-mini-tap:hover{border-color:var(--amber-dim,#7d6945)}',
            '.h2-mini .v{font-size:14px;line-height:1.2;color:var(--amber-bright,#f5dfb0);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-mini .v .u{font-size:8px;color:var(--ash);margin-left:2px}',
            '.h2-mini .k{font-size:8px;letter-spacing:.1em;color:var(--ash);margin-top:4px}',
            '.h2-mini .s{font-size:8px;line-height:1.35;color:var(--ash-dim,#5b564d);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-mini-go{color:var(--amber-dim,#7d6945)!important;margin-top:5px!important}',
            '.h2-mini-act{display:flex;gap:4px;margin-top:6px}',
            '.h2-mini-btn{flex:1;min-height:22px;padding:2px 4px;border:1px solid var(--line);border-radius:5px;background:transparent;color:var(--amber);font-family:inherit;font-size:10px;line-height:1;cursor:pointer}',
            '.h2-mini-btn[disabled]{opacity:.4}',
            '.h2-mini-btn:active{transform:scale(.96)}',
            '.h2-mini-inp{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--amber-bright,#f5dfb0);font-family:inherit;font-size:13px;padding:3px 4px;min-width:0}',
            '.h2-mini-inp:focus{outline:none;border-color:var(--amber)}',
            '.h2-sheet{position:fixed;left:0;right:0;top:0;bottom:66px;z-index:260;display:flex;align-items:flex-end;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2-sheet-bg{position:absolute;inset:0;background:rgba(5,5,7,.72)}',
            '.h2-sheet-card{position:relative;width:100%;max-height:80vh;overflow:auto;padding:8px 14px 22px;border-top:1px solid var(--amber-dim,#7d6945);border-radius:16px 16px 0 0;background:var(--bg-panel,#111114);box-shadow:0 -18px 40px rgba(0,0,0,.55);animation:h2SheetUp .22s ease-out}',
            '.h2-sheet-grab{width:38px;height:4px;border-radius:2px;background:var(--line-bright,#464035);margin:2px auto 12px}',
            '.h2-sheet-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:0 0 10px}',
            '.h2-sheet-title{font-size:12px;letter-spacing:.12em;color:var(--amber)}',
            '.h2-sheet-sub{font-size:9px;letter-spacing:.08em;color:var(--ash);text-align:right}',
            '@keyframes h2SheetUp{from{transform:translateY(24px);opacity:.6}to{transform:none;opacity:1}}',
            '@media (min-width:520px){.h2-sheet{align-items:center;justify-content:center;padding:18px}.h2-sheet-card{max-width:430px;border:1px solid var(--line-bright,#464035);border-radius:14px;padding:12px 14px 18px}}',
            '@media (prefers-reduced-motion:reduce){.h2-sheet-card{animation:none}}',
            '.h2-hstats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px}',
            '.h2-hd-num{border:1px solid var(--line);border-radius:8px;padding:7px 6px;background:var(--bg-panel-2,#151519);text-align:center}',
            '.h2-hd-num .v{font-size:14px;color:var(--amber-bright,#f5dfb0);line-height:1.2}',
            '.h2-hd-num .k{font-size:8px;letter-spacing:.1em;color:var(--ash);margin-top:3px}',
            '.h2-hd-num .s{font-size:8px;color:var(--ash-dim,#5b564d);margin-top:2px;line-height:1.3}',
            '.h2-water{height:10px;border-radius:6px;border:1px solid var(--line);background:var(--bg-panel-2,#151519);overflow:hidden;margin-top:8px}',
            '.h2-water-fill{height:100%;background:linear-gradient(90deg,var(--amber-dim,#7d6945),var(--amber));transition:width .35s ease;animation:h2Fill .6s ease-out}',
            '@keyframes h2Fill{from{opacity:.35}to{opacity:1}}',
            '.h2-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px}',
            '.h2-hchart{width:100%;height:76px;display:block;margin-top:8px;color:var(--amber-dim,#7d6945)}',
            '.h2-sleep-line,.h2-bp-line{stroke-dasharray:420;stroke-dashoffset:420;animation:h2Draw 1.6s ease-out forwards}',
            '.h2-sleep-bar,.h2-bp-bar{animation:h2Fill .8s ease-out}',
            '@keyframes h2Draw{to{stroke-dashoffset:0}}',
            '@media (prefers-reduced-motion:reduce){.h2-sleep-line,.h2-bp-line{animation:none;stroke-dashoffset:0}.h2-water-fill{animation:none}}',
            /* --- «Данные»: спокойная сводка, полоса метрик, строка дневника --- */
            '.h2-head-btn{align-items:center}',
            '.h2-edit{border:1px solid var(--line);border-radius:7px;background:transparent;color:var(--amber);font-family:inherit;font-size:9px;letter-spacing:.08em;padding:6px 9px;cursor:pointer}',
            '.h2-edit:hover{border-color:var(--amber)}',
            '.h2-body{padding-bottom:8px}',
            '.h2-sum-lite{gap:2px;margin-top:12px}',
            '.h2-sum-lite .h2-sum-c{border:none;background:transparent;text-align:left;padding:2px 4px 2px 0}',
            '.h2-sum-lite .h2-sum-c .v{font-size:23px;white-space:normal;line-height:1.1}',
            '.h2-sum-lite .h2-sum-c:first-child .v{font-size:28px}',
            '.h2-sum-lite .h2-sum-c .v .u{font-size:9px}',
            '.h2-sum-lite .h2-sum-c .k{font-size:9px;letter-spacing:.02em;color:var(--ash);margin-top:5px;text-transform:none}',
            '.h2-sum-lite .h2-sum-c .s{font-size:8px;line-height:1.3;margin-top:1px}',
            '.h2-sum-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:2px}',
            '.h2-sum-cap{font-size:9px;color:var(--ash);letter-spacing:.02em}',
            '.h2-sum-edit{border:none;background:transparent;color:var(--amber);font-family:inherit;font-size:10px;letter-spacing:.02em;padding:4px 0;cursor:pointer}',
            '.h2-sum-edit:hover{color:var(--amber-bright,#f5dfb0)}',
            '.h2-quickcard{padding:9px 11px 10px}',
            '.h2-quick{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0}',
            '.h2-qm{min-width:0;padding:2px 8px;border:0;border-left:1px solid var(--line);background:transparent;text-align:left;font-family:inherit;color:var(--text)}',
            '.h2-qm:first-child{border-left:0;padding-left:0}',
            '.h2-qm .k{font-size:9px;color:var(--ash);letter-spacing:0;text-transform:none}',
            '.h2-qm .v{font-size:16px;line-height:1.2;color:var(--amber-bright,#f5dfb0);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-qm .v .u{font-size:9px;color:var(--ash);margin-left:2px}',
            '.h2-qm .s{font-size:8px;line-height:1.3;color:var(--ash-dim,#5b564d);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-qm-tap{cursor:pointer}',
            '.h2-qm-tap:hover .v{color:var(--amber)}',
            '.h2-qm-act{display:flex;gap:4px;margin-top:5px}',
            '.h2-qbtn{width:24px;height:22px;border:1px solid var(--line);border-radius:5px;background:transparent;color:var(--amber);font-family:inherit;font-size:11px;line-height:1;cursor:pointer;padding:0}',
            '.h2-qbtn[disabled]{opacity:.35}',
            '.h2-qbtn:active{transform:scale(.94)}',
            '.h2-qinp{width:100%;box-sizing:border-box;border:0;border-bottom:1px dashed var(--line-bright,#464035);background:transparent;color:var(--amber-bright,#f5dfb0);font-family:inherit;font-size:15px;padding:0 0 2px;min-width:0}',
            '.h2-qinp:focus{outline:none;border-color:var(--amber)}',
            '.h2-dirow{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;text-align:left;font-family:inherit;cursor:pointer;transition:border-color .18s ease}',
            '.h2-dirow:hover{border-color:var(--amber-dim,#7d6945)}',
            '.h2-diary-main{display:flex;flex-direction:column;gap:3px;min-width:0}',
            '.h2-diary-t{font-size:12px;color:var(--text)}',
            '.h2-diary-s{font-size:9px;line-height:1.4;color:var(--ash);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-diary-go{font-size:9px;letter-spacing:.04em;color:var(--amber);white-space:nowrap}',
            /* --- «Состояние»: пошаговый опросник --- */
            '.h2q-pane{animation:h2qIn .24s ease-out both;scroll-margin-top:96px}',
            '.h2q-top{display:flex;align-items:baseline;justify-content:space-between;gap:10px}',
            '.h2q-topic{font-size:10px;letter-spacing:.1em;color:var(--amber);text-transform:uppercase}',
            '.h2q-step{font-size:9px;color:var(--ash);white-space:nowrap}',
            '.h2q-ask{font-size:22px;line-height:1.2;color:var(--text);margin-top:12px}',
            '.h2q-hint{font-size:10px;line-height:1.5;color:var(--ash);margin-top:6px}',
            '.h2q-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}',
            '@media (min-width:560px){.h2q-grid{grid-template-columns:repeat(3,minmax(0,1fr))}}',
            '.h2q-tile{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:12px 11px;border:1px solid var(--line);border-radius:12px;background:var(--bg-panel-2,#151519);color:var(--text);font-family:inherit;text-align:left;cursor:pointer;transition:border-color .18s ease,transform .18s ease,background .18s ease}',
            '.h2q-tile:hover{border-color:var(--amber-dim,#7d6945);background:rgba(226,190,125,.05);transform:translateY(-1px)}',
            '.h2q-tile:active{transform:scale(.99)}',
            '.h2q-ico{color:var(--amber);opacity:.9;line-height:0}',
            '.h2q-tl{font-size:12px;letter-spacing:.08em;margin-top:5px}',
            '.h2q-th{font-size:8px;line-height:1.4;color:var(--ash);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}',
            '.h2q-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}',
            '.h2q-stat{border-top:1px solid var(--line);padding-top:6px;min-width:0}',
            '.h2q-stat b{display:block;font-size:10px;font-weight:400;line-height:1.3;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2q-stat span{display:block;font-size:8px;color:var(--ash);margin-top:2px;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2q-link{display:block;margin-top:10px;border:none;background:transparent;color:var(--amber);font-family:inherit;font-size:9px;letter-spacing:.06em;cursor:pointer;padding:4px 0;text-align:left}',
            '.h2q-prog{height:2px;border-radius:2px;background:var(--line);margin-top:10px;overflow:hidden}',
            '.h2q-prog i{display:block;height:100%;background:var(--amber);transition:width .3s ease}',
            '.h2q-q{font-size:17px;line-height:1.35;color:var(--text);margin-top:12px}',
            '.h2q-reshead{font-size:19px;line-height:1.25;color:var(--text);margin-top:2px}',
            '.h2q-ressub{font-size:9px;line-height:1.4;color:var(--ash);letter-spacing:.04em;margin-top:3px}',
            '.h2q-opts{display:flex;flex-direction:column;gap:6px;margin-top:12px}',
            '.h2q-opt{display:flex;justify-content:space-between;gap:8px;align-items:center;width:100%;padding:11px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;color:var(--text);font-family:inherit;font-size:12px;line-height:1.35;text-align:left;cursor:pointer;animation:h2qIn .2s ease-out both}',
            '.h2q-opt:hover{border-color:var(--amber);background:rgba(226,190,125,.06)}',
            '.h2q-opt:active{transform:scale(.995)}',
            '.h2q-opt .a{color:var(--amber);opacity:.65;font-size:11px}',
            '.h2q-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px}',
            '.h2q-back{border:none;background:transparent;color:var(--ash);font-family:inherit;font-size:9px;letter-spacing:.06em;cursor:pointer;padding:6px 0}',
            '.h2q-back[disabled]{opacity:.35}',
            '.h2q-urgent{border:1px solid #d96b43;border-radius:12px;padding:12px;background:rgba(217,107,67,.1);margin-bottom:10px;animation:h2qIn .24s ease-out both}',
            '.h2q-urgent-t{font-size:12px;letter-spacing:.14em;color:#ffb59b}',
            '.h2q-flag{font-size:10px;line-height:1.5;color:var(--text);margin-top:6px}',
            '.h2q-urgent-row{display:flex;align-items:baseline;gap:8px;margin-top:8px;font-size:9px;color:var(--ash)}',
            '.h2q-urgent-row b{font-size:22px;line-height:1;color:var(--amber-bright,#f5dfb0);letter-spacing:.04em}',
            '.h2q-urgent .h2-btn{margin-top:9px}',
            '.h2q-dir{border:1px solid var(--line);border-radius:12px;padding:10px 11px;margin-top:8px;background:var(--bg-panel-2,#151519);animation:h2qIn .28s ease-out both}',
            '.h2q-dir-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}',
            '.h2q-dir-t{font-size:13px;line-height:1.3;color:var(--amber-bright,#f5dfb0)}',
            '.h2q-dir-spec{font-size:8px;line-height:1.3;color:var(--ash);text-align:right}',
            '.h2q-lbl{font-size:8px;letter-spacing:.12em;color:var(--amber-dim,#7d6945);margin-top:8px}',
            '.h2q-txt{font-size:10px;line-height:1.5;color:var(--text);margin-top:2px}',
            '.h2q-txt.dim{color:var(--ash)}',
            '.h2q-dir-flat{border:none;border-top:1px dashed var(--line);border-radius:0;background:transparent;padding:8px 0 0;margin-top:8px;animation:none}',
            '.h2q-exam{border-top:1px solid var(--line);padding:8px 0}',
            '.h2q-exam summary{display:grid;grid-template-columns:auto 1fr;gap:2px 8px;cursor:pointer;list-style:none;outline:none}',
            '.h2q-exam summary::-webkit-details-marker{display:none}',
            '.h2q-exam-d{font-size:9px;color:var(--ash);white-space:nowrap}',
            '.h2q-exam-t{font-size:10px;letter-spacing:.06em;color:var(--amber);line-height:1.4}',
            '.h2q-exam-r{grid-column:1/-1;font-size:10px;line-height:1.4;color:var(--text)}',
            '.h2q-exam[open] summary{margin-bottom:2px}',
            '.h2q-exam-body{padding:4px 0 2px 10px;border-left:1px solid var(--line);margin-top:6px}',
            '.h2q-ans{display:flex;flex-direction:column;gap:1px;margin-top:6px}',
            '.h2q-ans span{font-size:9px;line-height:1.4;color:var(--ash)}',
            '.h2q-ans b{font-size:10px;font-weight:400;line-height:1.4;color:var(--text)}',
            '@keyframes h2qIn{from{opacity:0;transform:translateY(5px)}to{opacity:1;transform:none}}',
            '@media (max-width:380px){.h2q-ask{font-size:19px}.h2-sum-lite .h2-sum-c .v{font-size:20px}.h2-sum-lite .h2-sum-c:first-child .v{font-size:24px}.h2-qm{padding:2px 5px}.h2-qm .v{font-size:14px}.h2-qbtn{width:22px}}',
            '@media (prefers-reduced-motion:reduce){.h2q-pane,.h2q-opt,.h2q-dir,.h2q-urgent{animation:none}.h2q-prog i{transition:none}.h2q-tile{transition:none}}',
            '.h2-hist-groups{max-height:none;overflow:visible}',
            /* ЖЁЛ в «Данных» — свёрнутая строка, чтобы не спорить со сводкой */
            '.h2-lung{padding:10px 14px}',
            '.h2-lung-row{display:flex;justify-content:space-between;align-items:center;gap:8px;font-family:inherit;font-size:12px;cursor:pointer;list-style:none;outline:none;color:var(--text)}',
            '.h2-lung-row::-webkit-details-marker{display:none}',
            '.h2-lung-row::marker{content:""}',
            '.h2-lung-name{letter-spacing:0;text-transform:none}',
            '.h2-lung-state{font-size:9px;letter-spacing:.08em;color:var(--amber);text-transform:uppercase}',
            '.h2-lung[open]>summary{margin-bottom:4px}',
            '.h2-lung>summary span:last-child{color:var(--amber)}'
        ];
        CSS_KB = A.concat([h2SubtabCss()]).join("\n");
        return CSS_KB;
    }

    var CSS = "";
    var CSS_KB = "";
    /* H2_WIRE_SUB3: подвкладка раздела здоровья (DATA | SLEEP | STATE | HISTORY) */
    function h2SubtabGet() {
        return h2SubNormalize(h2GetSubtab()) || H2_SUBTAB.DATA;
    }
    function h2SubtabNormalizeTarget(v) {
        return h2SubNormalize(v) || H2_SUBTAB.DATA;
    }
    function h2SubtabSet(panel, v) {
        var t = h2SubtabNormalizeTarget(v);
        h2SetSubtab(t);
        try { h2ApplySubtab(panel || panelEl(), t); } catch (e) {}
        return t;
    }

    var TAB = { OVERVIEW: "overview", PICK: "pick", ANALYSIS: "analysis" };
    var UI = {
    subtab: "DATA",  /* H2_WIRE_SUB2 */
    subtab: "DATA",  /* H2_WIRE_SUBTABS */
        tab: TAB.OVERVIEW,
        search: "",
        group: "",
        selected: {},
        draft: { date: "", memo: "", temp: "", editId: "" },
        lastAnalysis: null,
        dedupe: null,
        infoOpen: {},
        coachFlash: "",
        lastRender: "",
        htab: "DATA",
        hist: { kind: "all", from: "", to: "" },
        bpForm: { sys: "", dia: "", pulse: "" },
        /* Лист «Изменить»: постоянной формы на экране больше нет. */
        profOpen: false,
        profDraft: {},
        /* Дневник питания раскрыт по ссылке из блока «Питание». */
        diaryOpen: false,
        /* Пошаговый опросник «Состояние» (живёт только в памяти). */
        quiz: { topic: "", step: 0, answers: {}, result: null }
    };
    var DOM = { panel: null, lastHtml: "", listeners: false };

    function doc() {
        try { if (window.document) return window.document; } catch (e) {}
        var dd = null;
        try { dd = document; } catch (e) { dd = null; }
        return dd;
    }

    function byId(id) {
        try {
            var d = doc();
            if (d && typeof d.getElementById === "function") return d.getElementById(id);
        } catch (e) {}
        return null;
    }

    function panelEl() {
        try {
            var d = doc();
            if (d && typeof d.querySelector === "function") {
                var p = d.querySelector("#health2-panel");
                if (p) return p;
            }
        } catch (e) {}
        return byId("health2-panel") || DOM.panel;
    }

    function resetDraft() {
        UI.draft = { date: todayStr(), memo: "", temp: "", editId: "" };
    }

    function selectedCount() {
        var n = 0, k;
        for (k in UI.selected) if (Object.prototype.hasOwnProperty.call(UI.selected, k)) n++;
        return n;
    }

    function selectedList() {
        var out = [], k;
        for (k in UI.selected) if (Object.prototype.hasOwnProperty.call(UI.selected, k)) out.push(k);
        return out;
    }

    function levelBars(level) {
        var n = intClamp(level, 1, 5, 3), h = '<span class="h2-bars" aria-hidden="true">';
        for (var i = 1; i <= 5; i++) h += '<i class="' + (i <= n ? "on" : "") + '"></i>';
        return h + '</span>';
    }

    function confBars(score) {
        var n = intClamp(Math.round(num(score, 0) / 20), 0, 5), h = '<span class="h2-bars h2-bars-c" aria-hidden="true">';
        for (var i = 1; i <= 5; i++) h += '<i class="' + (i <= n ? "on" : "") + '"></i>';
        return h + '</span>';
    }

    function chipHtml(sid, on) {
        var s = SYM_BY_ID[sid];
        if (!s) return "";
        return '<button type="button" class="h2-sym' + (on ? " on" : "") + (s.danger ? " red" : "") +
            (s.sys === "mind" ? " mind" : "") + '" data-act="toggle-sym" data-sid="' + esc(sid) + '">' + esc(s.name) + '</button>';
    }

    function privacyHtml() {
        return '<div class="h2-privacy">Данные хранятся только на этом устройстве. Ничего не отправляется.</div>';
    }

    function disclaimerHtml() {
        return '<div class="h2-disc"><div class="h2-disc-t">ЭТО НЕ ДИАГНОЗ</div>' +
            '<div class="h2-disc-w">' + esc(KB_DISCLAIMER) + '</div></div>';
    }

    function backRowHtml() {
        return '<div class="h2-row" style="margin-top:8px;"><button type="button" class="h2-btn h2-btn-ghost g" data-act="back-overview">НАЗАД</button></div>';
    }

    function overviewHtml(st) {
        var h = [], recs = st.symptoms, i;
        var summary = buildSummary(recs);
        var todayRecs = [];
        for (i = 0; i < recs.length; i++) if (recs[i].date === todayStr()) todayRecs.push(recs[i]);
        h.push('<div class="h2-card">');
        h.push('<div class="h2-head"><span class="h2-title">ЖУРНАЛ</span><span class="h2-sub">' +
            (recs.length ? "ЗАПИСЕЙ: " + recs.length : "ПОКА ПУСТО") + '</span></div>');
        h.push(privacyHtml());
        h.push('<div class="h2-row" style="margin-top:10px;">');
        h.push('<button type="button" class="h2-btn h2-btn-main g" data-act="open-pick">У МЕНЯ ПРОБЛЕМА</button>');
        h.push('</div>');
        if (todayRecs.length) {
            h.push('<div class="h2-row" style="margin-top:6px;">');
            h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="open-pick-today">ДОПИСАТЬ ЗА СЕГОДНЯ</button>');
            h.push('</div>');
        }
        h.push('<div class="h2-row" style="margin-top:6px;">');
        h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="open-analysis">РАЗБОР ЖУРНАЛА</button>');
        h.push('</div>');
        h.push('</div>');
        if (recs.length) {
            var early = redFlagList(buildContext(st), st);
            if (early.length) h.push(redFlagsHtml(early, false));
            if (hasSelfHarmFlag(early)) h.push(selfHarmHtml());
        }
        h.push(summaryHtml(summary, todayRecs.length));
        h.push(historyHtml(recs));
        h.push(disclaimerHtml());
        return h.join("");
    }

    function summaryHtml(summary, todayCount) {
        var h = [], total = 0, n = 0, i;
        h.push('<div class="h2-card">');
        h.push('<div class="h2-head"><span class="h2-title">СВОДКА ЗА ' + WINDOW_DAYS + ' ДНЕЙ</span><span class="h2-sub">СЕГОДНЯ: ' +
            todayCount + '</span></div>');
        for (i = 0; i < summary.symptoms.length; i++) { total += summary.symptoms[i].sumLevel; n += summary.symptoms[i].days; }
        var avg = n ? Math.round((total / n) * 10) / 10 : 0;
        h.push('<div class="h2-stat-grid">');
        h.push('<div class="h2-stat"><div class="v">' + summary.records + '</div><div class="k">ЗАПИСЕЙ</div></div>');
        h.push('<div class="h2-stat"><div class="v">' + summary.symptoms.length + '</div><div class="k">СИМПТОМОВ</div></div>');
        h.push('<div class="h2-stat"><div class="v">' + (avg || "—") + '</div><div class="k">СРЕДНЯЯ СИЛА</div></div>');
        h.push('</div>');
        if (!summary.records) {
            h.push('<div class="h2-empty">Пока нет записей за ' + WINDOW_DAYS + ' дней.</div>');
        } else {
            if (summary.repeated.length) {
                h.push('<div class="h2-micro" style="margin:8px 0 4px; color:var(--amber-dim);">ПОВТОРЯЮТСЯ</div>');
                for (i = 0; i < summary.repeated.length && i < 8; i++) {
                    var s = summary.repeated[i];
                    h.push('<div class="h2-repeat-row"><span class="n">' + esc(symName(s.sid)) + '</span><span class="d">' +
                        s.days + ' ' + pluralRu(s.days, "день", "дня", "дней") + '</span></div>');
                }
            }
        }
        h.push('</div>');
        return h.join("");
    }

    function historyHtml(records) {
        var h = [], i;
        h.push('<div class="h2-card">');
        h.push('<div class="h2-head"><span class="h2-title">ИСТОРИЯ</span><span class="h2-sub">' +
            (records.length ? "ВСЕГО " + records.length : "ПУСТО") + '</span></div>');
        if (!records.length) h.push('<div class="h2-empty">Здесь появятся записи о самочувствии.</div>');
        for (i = 0; i < records.length && i < MAX_SESSIONS_SHOWN; i++) h.push(entryHtml(records[i]));
        h.push('</div>');
        return h.join("");
    }

    function entryHtml(r) {
        if (!r || !ID_RE.test(String(r.id || ""))) return "";
        var h = [], i;
        h.push('<div class="h2-entry">');
        h.push('<div class="h2-entry-top"><span class="h2-entry-date">' + esc(fmtDay(r.date)) + '</span>');
        if (r.temp != null) h.push('<span class="h2-entry-temp">t ' + esc(formatTemp(r.temp)) + '</span>');
        h.push('</div><div class="h2-entry-items">');
        for (i = 0; i < r.items.length; i++) {
            h.push('<span class="h2-tag' + (isDangerSym(r.items[i].sid) ? " danger" : "") + '">' + esc(symName(r.items[i].sid)) +
                levelBars(r.items[i].level) + '</span>');
        }
        h.push('</div>');
        if (r.memo) h.push('<div class="h2-memo">' + esc(r.memo) + '</div>');
        h.push('<button type="button" class="h2-del" data-act="del-entry" data-id="' + esc(r.id) + '" aria-label="Удалить">✕</button>');
        h.push('</div>');
        return h.join("");
    }

    function formatTemp(t) {
        var n = num(t, null);
        if (n === null) return "—";
        return String(Math.round(n * 10) / 10).replace(".", ",");
    }

    function countInGroup(gid) {
        var n = 0;
        for (var i = 0; i < SYMPTOMS.length; i++) if (SYMPTOMS[i].group === gid) n++;
        return n;
    }

    function filterSymptoms(query, group) {
        var q = normSearch(query), out = [], i, s;
        for (i = 0; i < SYMPTOMS.length; i++) {
            s = SYMPTOMS[i];
            if (group) {
                if (group === "body" && s.sys !== "body") continue;
                else if (group === "mind" && s.sys !== "mind") continue;
                else if (group !== "body" && group !== "mind" && s.group !== group) continue;
            }
            if (q && normSearch(s.name).indexOf(q) === -1) continue;
            out.push(s.id);
        }
        return out;
    }

    function pickHtml() {
        var h = [], i, list, sel = selectedList();
        h.push('<div class="h2-card">');
        h.push('<div class="h2-head"><span class="h2-title">У МЕНЯ ПРОБЛЕМА</span><span class="h2-sub">ВЫБРАНО: ' + selectedCount() + '</span></div>');
        h.push('<label class="h2-fld" style="display:block;"><span>ПОИСК</span>' +
            '<input class="h2-input" type="text" data-inp="search" value="' + esc(UI.search) + '" placeholder="голова, тошнота, тревога" autocomplete="off"></label>');
        h.push('<div class="h2-groups"><button type="button" class="h2-grp' + (!UI.group ? " on" : "") +
            '" data-act="group" data-group="">ВСЕ</button>');
        for (i = 0; i < GROUPS.length; i++) {
            h.push('<button type="button" class="h2-grp' + (UI.group === GROUPS[i].id ? " on" : "") +
                '" data-act="group" data-group="' + esc(GROUPS[i].id) + '">' + esc(GROUPS[i].label) + '</button>');
        }
        h.push('</div>');
        list = filterSymptoms(UI.search, UI.group);
        h.push('<div class="h2-sympick">');
        for (i = 0; i < list.length; i++) h.push(chipHtml(list[i], !!UI.selected[list[i]]));
        h.push('</div>');
        if (sel.length) {
            h.push('<div class="h2-selected"><div class="h2-micro" style="margin-bottom:4px; color:var(--amber-dim);">СИЛА (1–5) И СКОЛЬКО ДЛИТСЯ</div>');
            for (i = 0; i < sel.length; i++) {
                var d = UI.selected[sel[i]];
                h.push('<div class="h2-pickrow"><span class="nm">' + esc(symName(sel[i])) + '</span>');
                h.push('<select class="h2-input" data-sel="level" data-sid="' + esc(sel[i]) + '">');
                for (var l = 1; l <= 5; l++) h.push('<option value="' + l + '"' + (num(d.level, 3) === l ? " selected" : "") + '>' + l + '</option>');
                h.push('</select>');
                h.push('<select class="h2-input dur" data-sel="duration" data-sid="' + esc(sel[i]) + '">');
                for (var k = 0; k < DURATIONS.length; k++) {
                    h.push('<option value="' + DURATIONS[k].id + '"' + (d.duration === DURATIONS[k].id ? " selected" : "") + '>' +
                        esc(DURATIONS[k].label) + '</option>');
                }
                h.push('</select>');
                h.push('<button type="button" class="rm" data-act="remove-sym" data-sid="' + esc(sel[i]) + '" aria-label="Убрать">✕</button></div>');
            }
            h.push('</div>');
        } else {
            h.push('<div class="h2-empty">Пока ничего не выбрано. Нажми на симптом выше.</div>');
        }
        h.push('<div class="h2-grid2">');
        h.push('<label class="h2-fld"><span>ДАТА</span><input class="h2-input" type="date" data-inp="date" value="' + esc(UI.draft.date) + '"></label>');
        h.push('<label class="h2-fld"><span>ТЕМПЕРАТУРА</span><input class="h2-input" type="number" inputmode="decimal" step="0.1" min="30" max="45" data-inp="temp" value="' +
            esc(UI.draft.temp) + '" placeholder="необязательно"></label>');
        h.push('</div>');
        h.push('<label class="h2-fld" style="display:block;"><span>ЗАМЕТКА (' + esc(UI.draft.memo.length) + '/' + MAX_MEMO + ')</span>' +
            '<textarea class="h2-input" data-inp="memo" maxlength="' + MAX_MEMO + '">' + esc(UI.draft.memo) + '</textarea></label>');
        h.push('<div class="h2-row"><button type="button" class="h2-btn h2-btn-main g" data-act="save-entry"' +
            (selectedCount() ? "" : " disabled") + '>ЗАПИСАТЬ</button></div>');
        h.push('<div class="h2-row" style="margin-top:6px;">');
        h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="back-overview">НАЗАД</button>');
        h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="clear-sel"' + (selectedCount() ? "" : " disabled") + '>СБРОСИТЬ</button>');
        h.push('</div>');
        h.push('</div>');
        return h.join("");
    }

    function redFlagsHtml(flags, dark) {
        var h = [], i;
        h.push('<div class="h2-flag' + (dark ? "" : " soft") + '">');
        h.push('<div class="t">⚠ КРАСНЫЙ ФЛАГ</div>');
        for (i = 0; i < flags.length; i++) h.push('<div class="w"><b>' + esc(flags[i].title) + '.</b> ' + esc(flags[i].why) + '</div>');
        h.push('<div class="sos">112</div>');
        h.push('<div class="tel">Бесплатно и круглосуточно: <b>8-800-2000-122</b></div>');
        h.push('<button type="button" class="h2-btn h2-btn-dangerline g" data-act="show-emergency">ЭКСТРЕННЫЙ ЭКРАН</button>');
        h.push('</div>');
        return h.join("");
    }

    function hasSelfHarmFlag(flags) {
        for (var i = 0; i < arrOf(flags).length; i++) if (flags[i] && flags[i].id === "self_harm") return true;
        return false;
    }

    function selfHarmHtml() {
        return kbSosHtml({
            title: "ЕСЛИ ЕСТЬ МЫСЛИ О ВРЕДЕ СЕБЕ — ЭТО НЕ СЛАБОСТЬ",
            why: "Пожалуйста, не оставайтесь с этим один на один. Позвоните прямо сейчас — даже если не знаете, что сказать."
        });
    }

    function analysisHtml() {
        var res = UI.lastAnalysis, h = [];
        h.push('<div class="h2-card">');
        h.push('<div class="h2-head"><span class="h2-title">РАЗБОР ЖУРНАЛА</span><span class="h2-sub">' + RULE_WINDOW_DAYS + ' ДНЕЙ</span></div>');
        if (!res) {
            h.push('<div class="h2-empty">Разбор ищет повторяющиеся сочетания симптомов за последние ' + RULE_WINDOW_DAYS + ' дней.</div>');
        } else if (res.selfHarm) {
            h.push(kbSosHtml(res.selfHarm));
        } else if (!res.enough) {
            h.push('<div class="h2-empty">' + esc(res.message || "Нужно немного больше записей.") + '</div>');
        } else {
            h.push('<div class="h2-why">' + esc(res.summary) + '</div>');
            for (var i = 0; i < res.physical.length; i++) h.push(findHtml(res.physical[i]));
            for (var j = 0; j < res.mental.length; j++) h.push(findHtml(res.mental[j]));
        }
        h.push('<div class="h2-row" style="margin-top:8px;"><button type="button" class="h2-btn g" data-act="run-analysis">ПЕРЕСЧИТАТЬ</button></div>');
        h.push('</div>');
        h.push(backRowHtml());
        h.push(disclaimerHtml());
        return h.join("");
    }

    function findHtml(f) {
        if (!f) return "";
        var h = [];
        h.push('<div class="h2-find">');
        h.push('<div class="h2-find-h"><span class="h2-find-t">' + esc(f.name || "") + '</span><span class="h2-conf">' +
            esc(f.confidence || 0) + '</span></div>');
        h.push(confBars(f.confidence));
        h.push('<div class="h2-micro" style="margin-top:4px;">' + esc(kbWord(f.confidence)) + '</div>');
        if (f.about) h.push('<div class="h2-why">' + esc(f.about) + '</div>');
        if (f.matched && f.matched.length) {
            var names = [];
            for (var i = 0; i < f.matched.length; i++) names.push(symName(f.matched[i]));
            h.push('<div class="h2-micro">СОВПАЛО: ' + esc(names.join(", ")) + '</div>');
        }
        if (f.advice && f.advice.length) {
            h.push('<div class="h2-do"><ol>');
            for (var k = 0; k < f.advice.length; k++) h.push('<li>' + esc(f.advice[k]) + '</li>');
            h.push('</ol></div>');
        }
        if (f.doctor) h.push('<div class="h2-doctor">ВРАЧ: <b>' + esc(DOCTOR_REC[f.doctor] ? DOCTOR_REC[f.doctor].who : f.doctor) + '</b></div>');
        h.push('</div>');
        return h.join("");
    }

    function dataRowHtml(label, id, val, unit, extra) {
        return '<label class="h2-fld"><span>' + esc(label) + '</span><input class="h2-input" type="number" inputmode="decimal" data-hin="' +
            esc(id) + '" value="' + esc(val) + '" placeholder="' + esc(extra || "—") + '"' +
            (unit ? ' data-unit="' + esc(unit) + '"' : "") + '></label>';
    }

    function dataNumHtml(label, val, sub, id) {
        return '<div class="h2-hd-num" data-hd="' + esc(id) + '"><div class="v">' + esc(val) + '</div><div class="k">' + esc(label) +
            '</div><div class="s">' + esc(sub) + '</div></div>';
    }

    function bmiWord(v) {
        var n = num(v, 0);
        if (!n) return "";
        if (n < 16) return "выраженный дефицит";
        if (n < 18.5) return "дефицит веса";
        if (n < 25) return "норма";
        if (n < 30) return "избыточный вес";
        if (n < 35) return "ожирение I";
        if (n < 40) return "ожирение II";
        return "ожирение III";
    }

    function sumCellHtml(label, val, unit, sub, id) {
        return '<div class="h2-sum-c" data-hd="' + esc(id) + '"><div class="v">' + esc(val) +
            (unit ? '<span class="u">' + esc(unit) + '</span>' : "") +
            '</div><div class="k">' + esc(label) + '</div><div class="s">' + esc(sub) + '</div></div>';
    }

    function miniValHtml(val, unit) {
        return '<div class="v">' + esc(val) + (unit ? '<span class="u">' + esc(unit) + '</span>' : "") + '</div>';
    }

    /* Нижний лист «Изменить»: те же поля, что раньше жили на экране
       постоянно. Сохранение — по кнопке, значения сразу на экране. */
    function profileSheetHtml(weight, height, age, sex, temp) {
        var hh = [];
        hh.push('<div class="h2-sheet" role="dialog" aria-modal="true" aria-label="Изменить данные здоровья">');
        hh.push('<div class="h2-sheet-bg" data-act="hclose"></div>');
        hh.push('<div class="h2-sheet-card">');
        hh.push('<div class="h2-sheet-grab" aria-hidden="true"></div>');
        hh.push('<div class="h2-sheet-head"><span class="h2-sheet-title">ИЗМЕНИТЬ ДАННЫЕ</span><span class="h2-sheet-sub">ВЕС · РОСТ · ВОЗРАСТ · ТЕМПЕРАТУРА</span></div>');
        hh.push('<div class="h2-grid2">');
        hh.push(dataRowHtml("ВЕС, КГ", "weight", weight, "кг"));
        hh.push(dataRowHtml("РОСТ, СМ", "height", height, "см"));
        hh.push(dataRowHtml("ВОЗРАСТ, ЛЕТ", "age", age, "лет"));
        hh.push(dataRowHtml("ТЕМПЕРАТУРА, °C", "temp", temp, "36,6"));
        hh.push('</div>');
        hh.push('<div class="h2-micro" style="margin-top:10px;">ПОЛ ДЛЯ РАСЧЁТОВ</div>');
        hh.push('<div class="h2-groups">');
        hh.push('<button type="button" class="h2-grp' + (sex === "m" ? " on" : "") + '" data-act="hsex" data-sex="m">МУЖ.</button>');
        hh.push('<button type="button" class="h2-grp' + (sex === "f" ? " on" : "") + '" data-act="hsex" data-sex="f">ЖЕН.</button>');
        hh.push('<button type="button" class="h2-grp' + (!sex ? " on" : "") + '" data-act="hsex" data-sex="">НЕ УКАЗЫВАТЬ</button>');
        hh.push('</div>');
        hh.push('<div class="h2-row" style="margin-top:12px;">');
        hh.push('<button type="button" class="h2-btn h2-btn-main" data-act="hsave">СОХРАНИТЬ</button>');
        hh.push('<button type="button" class="h2-btn h2-btn-ghost" data-act="hclose">ОТМЕНА</button>');
        hh.push('</div>');
        hh.push('<div class="h2-note">ИМТ и норма ЖЁЛ пересчитаются автоматически.</div>');
        hh.push('</div></div>');
        return hh.join("");
    }

    function dataTabHtml(st) {
        var root = objOf(readRoot());
        var h = root ? objOf(root.health) : {};
        var p = todayProfile(root);
        var hh = [];
        var dr = UI.profDraft || {};
        var weight = dr.weight != null && dr.weight !== "" ? dr.weight : (p.weight || (h && h.weight != null ? String(h.weight) : ""));
        var height = dr.height != null && dr.height !== "" ? dr.height : (p.height || (h && h.height != null ? String(h.height) : ""));
        var age = dr.age != null && dr.age !== "" ? dr.age : (p.age || (h && h.age != null ? String(h.age) : ""));
        var temp = dr.temp != null && dr.temp !== "" ? dr.temp : p.temp;
        var sex = p.sex || (h && (h.sex === "m" || h.sex === "f") ? h.sex : "");
        var bmi = "";
        var wN = num(weight, 0), htN = num(height, 0);
        if (wN > 0 && htN > 0) {
            var v = wN / ((htN / 100) * (htN / 100));
            if (isFinite(v) && v > 0 && v < 200) bmi = String(Math.round(v * 10) / 10);
        }
        var steps = p.steps;
        /* вода считается из общего источника с калориями (см. waterGlasses) */
        var water = waterGlasses(root, p.water);
        var calVals = caloriesVals();
        var kcalTxt = calVals.kcal !== null && calVals.kcal !== undefined ? String(Math.round(calVals.kcal)) : "—";
        var kcalSub = calVals.norm ? "из " + Math.round(calVals.norm) + " ккал" : "норма не задана";
        var sl = sleepList(), lastSleep = sl.length ? sl[0] : null;
        var bps = arrOf(root ? root.bpLog : null), lastBp = bps.length ? bps[0] : null;
        var sexTxt = sex === "m" ? "муж." : sex === "f" ? "жен." : "пол не указан";

        /* 1. Сводка тела. Один спокойный блок: четыре числа и одна
              кнопка «Изменить», которая открывает лист. */
        hh.push('<div class="h2-card h2-hero h2-body">');
        hh.push('<div class="h2-sum-top"><span class="h2-sum-cap">профиль тела</span>' +
            '<button type="button" class="h2-sum-edit" data-act="hopen">Изменить</button></div>');
        hh.push('<div class="h2-sum h2-sum-lite">');
        hh.push(sumCellHtml("ВЕС", weight || "—", weight ? "кг" : "", weight ? "сегодня" : "не указан", "weight"));
        hh.push(sumCellHtml("РОСТ", height || "—", height ? "см" : "", height ? "сегодня" : "не указан", "height"));
        hh.push(sumCellHtml("ИМТ", bmi || "—", "", bmi ? bmiWord(bmi) : "нужны вес и рост", "bmi"));
        hh.push(sumCellHtml("ВОЗРАСТ", age || "—", age ? "лет" : "", sexTxt, "age"));
        hh.push('</div>');
        hh.push('</div>');

        /* 2. Быстрые метрики одной полосой: вода, шаги, сон, давление. */
        hh.push('<div class="h2-card h2-quickcard">');
        hh.push('<div class="h2-quick">');
        hh.push('<div class="h2-qm" data-hd="water">');
        hh.push('<div class="k">Вода</div>');
        hh.push('<div class="v">' + esc(water) + '<span class="u">/ ' + GLASS_GOAL + '</span></div>');
        hh.push('<div class="h2-qm-act">' +
            '<button type="button" class="h2-qbtn" aria-label="Убрать стакан воды" data-act="hwater" data-d="-1"' + (water > 0 ? "" : " disabled") + '>−</button>' +
            '<button type="button" class="h2-qbtn" aria-label="Добавить стакан воды" data-act="hwater" data-d="1">+</button></div>');
        hh.push('</div>');
        hh.push('<div class="h2-qm h2-qm-inp" data-hd="steps">');
        hh.push('<div class="k">Шаги</div>');
        hh.push('<div class="v"><input class="h2-qinp" type="number" inputmode="numeric" min="0" max="100000" data-hin="steps" value="' +
            esc(steps ? String(steps) : "") + '" placeholder="0" aria-label="Шаги сегодня"></div>');
        hh.push('<div class="s">цель 8000</div>');
        hh.push('</div>');
        hh.push('<button type="button" class="h2-qm h2-qm-tap" data-hd="sleep" data-act="htab" data-tab="SLEEP">');
        hh.push('<div class="k">Сон</div>');
        hh.push('<div class="v">' + esc(lastSleep ? String(Math.round(num(lastSleep.hours, 0) * 10) / 10).replace(".", ",") : "—") +
            '<span class="u">ч</span></div>');
        hh.push('<div class="s">' + (lastSleep ? "прошлая ночь" : "нет записей") + '</div>');
        hh.push('</button>');
        hh.push('<button type="button" class="h2-qm h2-qm-tap" data-hd="bp" data-act="htab" data-tab="SLEEP">');
        hh.push('<div class="k">Давление</div>');
        hh.push('<div class="v">' + esc(lastBp ? num(lastBp.sys, 0) + "/" + num(lastBp.dia, 0) : "—") + '</div>');
        hh.push('<div class="s">' + (lastBp ? esc(bpCat(lastBp.sys, lastBp.dia)) : "нет записей") + '</div>');
        hh.push('</button>');
        hh.push('</div>');
        hh.push('</div>');

        /* 3. Дневник питания одной строкой: цифры и ссылка. Полный дневник
              разворачивается ниже, в своём слоте, и не грузит вкладку. */
        hh.push('<button type="button" class="h2-card h2-dirow" data-act="hdiary" aria-expanded="' + (UI.diaryOpen ? "true" : "false") + '">');
        hh.push('<span class="h2-diary-main"><span class="h2-diary-t">Дневник питания</span>' +
            '<span class="h2-diary-s">' + esc(kcalTxt) + ' ккал · ' + esc(kcalSub) + '</span></span>');
        hh.push('<span class="h2-diary-go">' + (UI.diaryOpen ? "Свернуть" : "Открыть") + ' →</span>');
        hh.push('</button>');

        /* Лист редактирования поверх экрана, а не постоянная форма. */
        if (UI.profOpen) hh.push(profileSheetHtml(weight, height, age, sex, temp));
        return hh.join("");
    }

    function sleepHoursView(hs) {
        if (hs.length) {
            var sum = 0;
            for (var i = 0; i < hs.length; i++) sum += num(hs[i], 0);
            return String(Math.round(sum / hs.length * 10) / 10).replace(".", ",");
        }
        var sl = sleepList();
        if (!sl.length) return "—";
        return String(Math.round(num(sl[0].hours, 0) * 10) / 10).replace(".", ",");
    }

    function sleepList() {
        var root = objOf(readRoot());
        var sl = arrOf(root ? root.sleepLog : null).filter(function (x) { return x && num(x.hours, 0) > 0; });
        return sl.slice(0, 60);
    }

    function bpCat(sys, dia) {
        var s2 = num(sys, 0), d2 = num(dia, 0);
        if (!s2 || !d2) return "";
        if (s2 >= 180 || d2 >= 110) return "очень высокое";
        if (s2 >= 140 || d2 >= 90) return "высокое";
        if (s2 >= 130 || d2 >= 85) return "повышенное";
        if (s2 < 90 || d2 < 60) return "низкое";
        return "норма";
    }

    function bpPulseCat(p) {
        var n = num(p, 0);
        if (!n) return "";
        if (n > 120) return "очень частый пульс";
        if (n > 100) return "частый пульс";
        if (n < 50) return "редкий пульс";
        return "пульс в норме";
    }

    function sleepBpSvg(pref) {
        var root = objOf(readRoot());
        var sl = sleepList();
        var pts = [];
        var i, v;
        for (i = sl.length - 1, v = 0; i >= 0 && v < 7; i--, v++) {
            var hv = num(sl[i].hours, 0);
            if (hv > 0) pts.push(hv);
        }
        var w = 300, hgt = 70, x, y, d = [], maxV = 12, minV = 4;
        for (i = 0; i < pts.length; i++) {
            x = pts.length > 1 ? 10 + (w - 20) * i / (pts.length - 1) : w / 2;
            var pv = Math.max(minV, Math.min(maxV, pts[i]));
            y = hgt - 8 - (pv - minV) / (maxV - minV) * (hgt - 16);
            d.push((i ? "L" : "M") + Math.round(x) + " " + Math.round(y));
        }
        var bars = [];
        for (i = 0; i < pts.length; i++) {
            x = pts.length > 1 ? 10 + (w - 20) * i / (pts.length - 1) : w / 2;
            var hh2 = Math.max(4, Math.min(1, pts[i] / 12) * 44);
            bars.push('<rect class="' + esc(pref) + '-bar" x="' + Math.round(x - 9) + '" y="' + Math.round(hgt - 6 - hh2) +
                '" width="18" height="' + Math.round(hh2) + '" rx="3" fill="currentColor" opacity="0.18"/>');
        }
        var svg = '<svg class="h2-hchart" viewBox="0 0 ' + w + ' ' + hgt + '" preserveAspectRatio="none" aria-hidden="true">' +
            '<line x1="0" y1="' + (hgt - 6) + '" x2="' + w + '" y2="' + (hgt - 6) + '" stroke="currentColor" stroke-opacity="0.25" stroke-width="1"/>' +
            bars.join("") +
            (pts.length > 1 ? '<path class="' + esc(pref) + '-line" d="' + d.join(" ") + '" fill="none" stroke="var(--amber)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' : "") +
            '</svg>';
        return svg;
    }

    function sleepTabHtml(st) {
        var root = objOf(readRoot());
        var hh = [], i;
        var sl = sleepList();
        var bp = arrOf(root ? root.bpLog : null);
        var hours = [];
        for (i = 0; i < sl.length && i < 7; i++) hours.push(num(sl[i].hours, 0));
        var avgSleep = sleepHoursView(hours);
        var qSum = 0, qN = 0;
        for (i = 0; i < sl.length && i < 7; i++) { if (sl[i].quality != null) { qSum += num(sl[i].quality, 0); qN++; } }
        var avgQ = qN ? String(Math.round(qSum / qN * 10) / 10).replace(".", ",") : "—";
        var lastBp = bp.length ? bp[0] : null;
        var lastPulse = lastBp && lastBp.pulse != null ? String(lastBp.pulse) : "—";

        hh.push('<div class="h2-card">');
        hh.push('<div class="h2-head"><span class="h2-title">СОН И ДАВЛЕНИЕ</span><span class="h2-sub">"ПОСЛЕДНИЕ 7 ЗАПИСЕЙ"</span></div>');
        hh.push('<div class="h2-hstats">');
        hh.push(dataNumHtml("СОН", avgSleep + " ч", "среднее за неделю", "sleep"));
        hh.push(dataNumHtml("КАЧЕСТВО", avgQ + " / 5", "по ощущениям", "sleepq"));
        hh.push(dataNumHtml("ДАВЛЕНИЕ", lastBp ? num(lastBp.sys, 0) + "/" + num(lastBp.dia, 0) : "—", lastBp ? bpCat(lastBp.sys, lastBp.dia) : "нет записей", "bp"));
        hh.push(dataNumHtml("ПУЛЬС", lastPulse, lastBp ? bpPulseCat(lastBp.pulse) : "нет записей", "pulse"));
        hh.push('</div>');
        hh.push('</div>');

        hh.push('<div class="h2-card">');
        hh.push('<div class="h2-head"><span class="h2-title">ГРАФИК СНА</span><span class="h2-sub">' +
            (sl.length ? "ЗАПИСЕЙ: " + sl.length : "ПОКА ПУСТО") + '</span></div>');
        if (!sl.length) {
            hh.push('<div class="h2-empty">Пока нет записей о сне. Добавь сон на экране «ТЕЛО» — и график появится здесь.</div>');
        } else {
            hh.push(sleepBpSvg("h2-sleep"));
            hh.push('<div class="h2-micro" style="margin-top:6px;">ПОСЛЕДНИЕ ЗАПИСИ</div>');
            for (i = 0; i < sl.length && i < 7; i++) {
                hh.push('<div class="h2-kbrep-row"><span class="n">' + esc(fmtDay(sl[i].date)) + '</span><span class="c">' +
                    esc(String(sl[i].hours).replace(".", ",")) + ' ч · качество ' + esc(String(sl[i].quality == null ? "—" : sl[i].quality)) + '</span></div>');
            }
        }
        hh.push('</div>');

        hh.push('<div class="h2-card">');
        hh.push('<div class="h2-head"><span class="h2-title">ДАВЛЕНИЕ И ПУЛЬС</span><span class="h2-sub">' +
            (bp.length ? "ЗАПИСЕЙ: " + bp.length : "ПОКА ПУСТО") + '</span></div>');
        hh.push('<div class="h2-grid3">');
        hh.push('<label class="h2-fld"><span>СИСТ.</span><input class="h2-input" type="number" inputmode="numeric" data-bpin="sys" value="' +
            esc(UI.bpForm.sys) + '" placeholder="120"></label>');
        hh.push('<label class="h2-fld"><span>ДИАСТ.</span><input class="h2-input" type="number" inputmode="numeric" data-bpin="dia" value="' +
            esc(UI.bpForm.dia) + '" placeholder="80"></label>');
        hh.push('<label class="h2-fld"><span>ПУЛЬС</span><input class="h2-input" type="number" inputmode="numeric" data-bpin="pulse" value="' +
            esc(UI.bpForm.pulse) + '" placeholder="70"></label>');
        hh.push('</div>');
        hh.push('<div class="h2-row" style="margin-top:8px;"><button type="button" class="h2-btn h2-btn-main g" data-act="bpsave">ЗАПИСАТЬ ДАВЛЕНИЕ</button></div>');
        if (bp.length) {
            hh.push(sleepBpSvg("h2-bp"));
            for (i = 0; i < bp.length && i < 10; i++) {
                hh.push('<div class="h2-kbrep-row"><span class="n">' + esc(String(bp[i].date || "") + " " + String(bp[i].time || "")) + '</span>' +
                    '<span class="c">' + esc(num(bp[i].sys, 0) + "/" + num(bp[i].dia, 0)) + ' · пульс ' + esc(num(bp[i].pulse, 0)) +
                    ' · ' + esc(bpCat(bp[i].sys, bp[i].dia)) + '</span></div>');
            }
        }
        hh.push('</div>');

        hh.push('<div class="h2-card">');
        hh.push('<div class="h2-head"><span class="h2-title">ЧТО ЭТО ЗНАЧИТ</span><span class="h2-sub">ОРИЕНТИРЫ</span></div>');
        hh.push('<div class="h2-kbg-l"><b>Давление:</b> норма до 130/85, высокое — от 140/90, низкое — ниже 90/60. Мерьте сидя, после 5 минут покоя.</div>');
        hh.push('<div class="h2-kbg-l"><b>Пульс:</b> в покое 60–80, до 100 — норма. Выше 100 — частый пульс.</div>');
        hh.push('<div class="h2-kbg-l"><b>Сон:</b> 7–9 часов и всё подряд без перезагрузки. Пару ночей по 5 часов стоит обсудить с врачом.</div>');
        hh.push('<div class="h2-kbdoctor"><b>К ВРАЧУ:</b> если давление выше 140/90 три дня подряд или пульс выше 100 в покое.</div>');
        hh.push('</div>');
        return hh.join("");
    }

    function histMonthKey(date) {
        return String(date || "").slice(0, 7);
    }

    function histFilterKinds() {
        return [["all", "ВСЁ"], ["fever", "ЖАР"], ["pain", "БОЛЬ"], ["mind", "ПСИХИКА"], ["sleep", "СОН"], ["gi", "ЖИВОТ"], ["skin", "КОЖА"]];
    }

    function histMatchKind(r, kind) {
        if (!kind || kind === "all") return true;
        var map = { fever: "temp", pain: "pain", mind: "mind", sleep: "sleep", gi: "gi", skin: "skin" };
        var k = map[kind] || kind, i, j;
        if (k === "temp") {
            if (r.temp != null) return true;
            for (i = 0; i < r.items.length; i++) if (/^(fever|subfebrile|chills|sweating)/.test(r.items[i].sid)) return true;
            return false;
        }
        for (i = 0; i < r.items.length; i++) {
            var g = SYM_BY_ID[r.items[i].sid];
            if (!g) continue;
            if (k === "mind") { if (g.sys === "mind") return true; continue; }
            if (k === "sleep") { if (g.group === "sleep") return true; continue; }
            if (k === "gi") { if (g.group === "gi") return true; continue; }
            if (k === "skin") { if (g.group === "skin") return true; continue; }
            if (k === "pain") {
                var nm = normSearch(g.name);
                if (nm.indexOf("боль") >= 0 || nm.indexOf("болит") >= 0 || nm.indexOf("болезн") >= 0) return true;
            }
        }
        return false;
    }

    function histFilter(recs) {
        var f = UI.hist || {}, out = [], i, r;
        for (i = 0; i < recs.length; i++) {
            r = recs[i];
            if (f.from && r.date < f.from) continue;
            if (f.to && r.date > f.to) continue;
            for (var j = 0; j < r.items.length; j++) { if (arrOf(r.items[j]).length) { break; } }
            if (!histMatchKind(r, f.kind)) continue;
            out.push(r);
        }
        return out;
    }

    function historyTabHtml(st) {
        var recs = st.symptoms, list = histFilter(recs), h = [], i, last = "";
        var f = UI.hist || {};
        /* Осмотры идут первыми: это свежий и понятный итог разбора. */
        h.push(examHistoryHtml(st));
        h.push('<div class="h2-card">');
        h.push('<div class="h2-head"><span class="h2-title">ИСТОРИЯ</span><span class="h2-sub">' +
            (recs.length ? "НАЙДЕНО " + list.length + " ИЗ " + recs.length : "ПОКА ПУСТО") + '</span></div>');
        h.push('<div class="h2-micro" style="margin-top:6px;">ТИП</div>');
        h.push('<div class="h2-groups h2-hist-groups">');
        var kinds = histFilterKinds();
        for (i = 0; i < kinds.length; i++) {
            h.push('<button type="button" class="h2-grp' + ((f.kind || "all") === kinds[i][0] ? " on" : "") +
                '" data-act="hhist" data-kind="' + esc(kinds[i][0]) + '">' + esc(kinds[i][1]) + '</button>');
        }
        h.push('</div>');
        h.push('<div class="h2-grid2">');
        h.push('<label class="h2-fld"><span>С ДАТЫ</span><input class="h2-input" type="date" data-hin="from" value="' + esc(f.from || "") + '"></label>');
        h.push('<label class="h2-fld"><span>ПО ДАТУ</span><input class="h2-input" type="date" data-hin="to" value="' + esc(f.to || "") + '"></label>');
        h.push('</div>');
        h.push('<div class="h2-row" style="margin-top:8px;">');
        h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="hhist" data-kind="all">СБРОСИТЬ ФИЛЬТРЫ</button>');
        h.push('<button type="button" class="h2-btn h2-btn-main g" data-act="htab" data-tab="STATE">НОВЫЙ РАЗБОР</button>');
        h.push('</div>');
        h.push('</div>');

        h.push('<div class="h2-card">');
        if (!list.length) {
            h.push('<div class="h2-empty">' + (recs.length ? "Под этот фильтр ничего не подходит. Попробуй другой тип или даты." : "Здесь появятся записи о самочувствии.") + '</div>');
        } else {
            for (i = 0; i < list.length && i < MAX_SESSIONS_SHOWN; i++) {
                var mo = histMonthKey(list[i].date);
                if (mo !== last) {
                    last = mo;
                    var mm = MONTHS_RU[num(mo.slice(5), 1) - 1] || "";
                    h.push('<div class="h2-micro" style="color:var(--amber-dim);margin:8px 0 4px;">' + esc(String(mo.slice(0, 4)) + " · " + String(mm)) + '</div>');
                }
                h.push(entryHtml(list[i]));
            }
            if (list.length > MAX_SESSIONS_SHOWN) {
                h.push('<div class="h2-micro" style="text-align:center;margin-top:6px;">ПОКАЗАНЫ ПЕРВЫЕ ' + MAX_SESSIONS_SHOWN + '</div>');
            }
        }
        h.push('</div>');
        h.push(disclaimerHtml());
        return h.join("");
    }

    function _legacySleepTabHtml(st) {
        var h = [];
        h.push('<div class="h2-card"><div class="h2-head"><span class="h2-title">СОН И ДАВЛЕНИЕ</span><span class="h2-sub">ПОКА ПУСТО</span></div>');
        h.push('<div class="h2-empty">Здесь будут сон, давление и пульс.</div></div>');
        return h.join("");
    }

    function emergencyOverlayHtml() {
        if (!objOf(UI.infoOpen).emergency) return "";
        var h = [];
        h.push('<div class="h2-emerg">');
        h.push('<div class="h2-emerg-t">ЭКСТРЕННЫЙ ЭКРАН</div>');
        h.push('<div class="h2-emerg-n">112</div>');
        h.push('<div class="h2-emerg-w">Единый номер экстренных служб. Позвоните, если есть опасность для жизни.</div>');
        h.push('<div class="h2-emerg-ph">');
        for (var i = 0; i < KB_PHONES.length; i++) {
            h.push('<div><span>' + esc(KB_PHONES[i].what) + '</span><b>' + esc(KB_PHONES[i].tel) + '</b></div>');
        }
        h.push('</div>');
        h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="hide-emergency">ВЕРНУТЬСЯ</button>');
        h.push('</div>');
        return h.join("");
    }

    /* =================================================================
       ПОДВКЛАДКА «СОСТОЯНИЕ»: пошаговый опросник.
       Бот задаёт вопросы, ответы ветвят следующие вопросы. В конце —
       не диагноз, а 2–3 вероятных направления: почему так вышло,
       что сделать сейчас и когда идти к врачу. Красные флаги — сверху.
       Каждый осмотр пишется в state.exams и в статистику.
       ================================================================= */

    var QUIZ_MAX_EXAMS = 100;

    var QUIZ_TOPICS = [
        { id: "head", name: "ГОЛОВА", hint: "боль · тяжесть · свет" },
        { id: "belly", name: "ЖИВОТ", hint: "боль · тошнота · стул" },
        { id: "sleep", name: "СОН", hint: "заснуть · выспаться" },
        { id: "anxiety", name: "ТРЕВОГА", hint: "напряжение · паника" },
        { id: "fatigue", name: "УСТАЛОСТЬ", hint: "нет сил · разбитость" },
        { id: "other", name: "ДРУГОЕ", hint: "грудь · спина · горло" }
    ];

    var QUIZ_ICONS = {
        head: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 19v-2.4c0-.9.5-1.4 1.1-2A6.2 6.2 0 0 0 6 10.2c0 1.7.6 2.8 1.5 3.8.6.7.9 1.1.9 2V19"/><path d="M9.5 19h6"/></svg>',
        belly: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="6.5"/><path d="M9.5 13c0-1.4 1.1-2.5 2.5-2.5s2.5 1.1 2.5 2.5"/><path d="M12 6.5V4"/></svg>',
        sleep: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 14.5A6.5 6.5 0 0 1 9.5 7c0-.6.1-1.2.2-1.7A7.5 7.5 0 1 0 19 14.3c-.7.2-1.4.2-2 .2z"/></svg>',
        anxiety: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h3l2-5 3 10 2.5-7 2 4H21"/></svg>',
        fatigue: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="15" height="8" rx="2"/><path d="M21 11v2"/><path d="M6 12h4"/></svg>',
        other: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 9v6M9 12h6"/></svg>'
    };

    /* Вариант: [значение, подпись]. when(a) включает вопрос в ветку. */
    var QUIZ_Q = {
        head: [
            { id: "dur", q: "Как давно это началось?", o: [["h", "Несколько часов"], ["d", "1–3 дня"], ["w", "Больше недели"], ["m", "Месяц и дольше"]] },
            { id: "char", q: "Какая это боль?", o: [["press", "Давит, сжимает обручем"], ["throb", "Пульсирует, чаще с одной стороны"], ["thunder", "Резкая, как удар, самая сильная в жизни"], ["dull", "Тупая и постоянная"]] },
            { id: "where", q: "Где болит сильнее всего?", o: [["forehead", "Лоб и глаза"], ["temple", "Виски"], ["back", "Затылок и шея"], ["all", "Вся голова"]] },
            { id: "worse", q: "Что усиливает боль?", o: [["light", "Свет, шум, экран"], ["move", "Наклон, кашель, движение"], ["stress", "Стресс и недосып"], ["none", "Ничего, сама по себе"]] },
            { id: "temp", q: "Температура сейчас?", o: [["no", "Нормальная"], ["sub", "До 38"], ["high", "38 и выше"], ["unknown", "Не мерил"]] },
            { id: "nausea", q: "Тошнит?", o: [["no", "Нет"], ["yes", "Тошнит"], ["vomit", "Была рвота"], ["light", "Тошнит и режет свет"]] },
            { id: "neck", q: "Получается наклонить голову к груди?", o: [["yes", "Да, свободно"], ["stiff", "Трудно, шея жёсткая"], ["unknown", "Не проверял"]] }
        ],
        belly: [
            { id: "where", q: "Где болит?", o: [["upper", "Сверху, под рёбрами"], ["navel", "Вокруг пупка"], ["lowright", "Справа внизу"], ["all", "По всему животу"]] },
            { id: "char", q: "Как болит?", o: [["ache", "Ноет"], ["colic", "Схватками, отпускает"], ["sharp", "Режет, остро"], ["burn", "Жжёт под ложечкой"]] },
            { id: "dur", q: "Как давно?", o: [["h", "Несколько часов"], ["d", "1–3 дня"], ["w", "Больше недели"], ["m", "Месяц и дольше"]] },
            { id: "stool", q: "Стул изменился?", o: [["normal", "Нет, как обычно"], ["loose", "Жидкий"], ["constip", "Запор"], ["blood", "Кровь или чёрный цвет"]] },
            { id: "nausea", q: "Тошнит?", o: [["no", "Нет"], ["yes", "Тошнит"], ["vomit", "Была рвота"], ["blood", "Кровь в рвоте"]] },
            { id: "temp", q: "Температура?", o: [["no", "Нормальная"], ["sub", "До 38"], ["high", "38 и выше"], ["unknown", "Не мерил"]] },
            { id: "food", q: "Связано с едой?", o: [["after", "После еды"], ["empty", "Натощак"], ["fatty", "После жирного"], ["no", "Не связано"]] }
        ],
        sleep: [
            { id: "kind", q: "Что со сном?", o: [["fall", "Долго не могу заснуть"], ["wake", "Часто просыпаюсь"], ["early", "Просыпаюсь слишком рано"], ["tired", "Сплю, но не высыпаюсь"]] },
            { id: "dur", q: "Как давно?", o: [["d", "Несколько дней"], ["w", "2–3 недели"], ["m", "Месяцы"], ["y", "Больше года"]] },
            { id: "hours", q: "Сколько часов сна выходит?", o: [["lt5", "Меньше 5"], ["5to7", "5–7"], ["7plus", "7 и больше"], ["irregular", "По-разному"]] },
            { id: "day", q: "Как днём?", o: [["ok", "Бодро"], ["sleepy", "Сонливость"], ["nap", "Засыпаю днём"], ["broken", "Разбитость и туман"]] },
            { id: "snore", q: "Храп или остановки дыхания?", o: [["no", "Нет"], ["yes", "Храплю"], ["stop", "Замечали остановки дыхания"], ["unknown", "Не знаю"]] },
            { id: "mood", q: "Настроение и тревога?", o: [["ok", "Спокойно"], ["low", "Подавленность"], ["anxious", "Тревога"], ["noforce", "Нет сил ни на что"]] }
        ],
        anxiety: [
            { id: "freq", q: "Как часто тревога?", o: [["episodes", "Отдельными эпизодами"], ["daily", "Почти каждый день"], ["constant", "Почти постоянно"], ["attacks", "Приступами с сердцебиением"]] },
            { id: "body", q: "Что происходит с телом?", o: [["heart", "Сердцебиение"], ["breath", "Не хватает воздуха"], ["muscle", "Напряжение в мышцах"], ["none", "Ничего заметного"]] },
            { id: "chest", q: "Бывает боль или давление в груди?", o: [["no", "Нет"], ["press", "Давит, сжимает"], ["radiate", "Отдаёт в руку или челюсть"], ["sharp", "Колет при вдохе"]] },
            { id: "sleep", q: "Как со сном?", o: [["ok", "Нормально"], ["fall", "Тяжело заснуть"], ["wake", "Просыпаюсь ночью"], ["short", "Сплю мало"]] },
            { id: "dur", q: "Как давно это?", o: [["d", "Несколько дней"], ["w", "2–3 недели"], ["m", "Месяцы"], ["y", "Больше года"]] },
            { id: "self", q: "Бывают мысли навредить себе?", o: [["no", "Нет"], ["past", "Бывало раньше"], ["now", "Есть сейчас"]] }
        ],
        fatigue: [
            { id: "dur", q: "Как давно нет сил?", o: [["d", "Несколько дней"], ["w", "2–3 недели"], ["m", "Месяцы"], ["y", "Больше года"]] },
            { id: "sleep", q: "Сколько спишь?", o: [["7plus", "7–9 часов"], ["5to7", "5–7 часов"], ["lt5", "Меньше 5 часов"], ["irregular", "По-разному"]] },
            { id: "kind", q: "Когда хуже?", o: [["morning", "Утром тяжело встать"], ["evening", "К вечеру"], ["all", "Всё время"], ["load", "После нагрузки"]] },
            { id: "weight", q: "Вес изменился без усилий?", o: [["same", "Нет"], ["lost", "Потерял"], ["gained", "Набрал"], ["unknown", "Не следил"]] },
            { id: "temp", q: "Температура?", o: [["no", "Нормальная"], ["sub", "До 38"], ["high", "38 и выше"], ["unknown", "Не мерил"]] },
            { id: "breath", q: "Одышка или сердцебиение?", o: [["no", "Нет"], ["load", "При нагрузке"], ["rest", "В покое"], ["heart", "Сильное сердцебиение"]] },
            { id: "mood", q: "Настроение?", o: [["ok", "Обычное"], ["low", "Подавленность"], ["anxious", "Тревога"], ["noforce", "Ничего не хочется"]] }
        ],
        other: [
            { id: "area", q: "Где беспокоит?", o: [["chest", "Грудь"], ["back", "Спина, поясница"], ["throat", "Горло"], ["skin", "Кожа"]] },
            { id: "chest", q: "Что в груди?", o: [["no", "Ничего, ошибся"], ["press", "Давит, сжимает"], ["radiate", "Отдаёт в руку или челюсть"], ["sharp", "Колет при вдохе"]], when: function (a) { return a.area === "chest"; } },
            { id: "throat", q: "Как глотается?", o: [["no", "Нормально"], ["swallow", "Больно глотать"], ["bad", "Трудно глотать даже слюну"]], when: function (a) { return a.area === "throat"; } },
            { id: "urine", q: "С мочеиспусканием всё обычно?", o: [["no", "Да, обычно"], ["often", "Часто и больно"], ["blood", "Есть кровь"]], when: function (a) { return a.area === "back"; } },
            { id: "itch", q: "Что с кожей?", o: [["no", "Ничего"], ["dry", "Сухость"], ["rash", "Сыпь или пятна"], ["strong", "Сильный зуд"]], when: function (a) { return a.area === "skin"; } },
            { id: "dur", q: "Как давно?", o: [["h", "Несколько часов"], ["d", "1–3 дня"], ["w", "Больше недели"], ["m", "Месяц и дольше"]] },
            { id: "char", q: "Как ощущается?", o: [["ache", "Ноет"], ["sharp", "Остро, режет"], ["burn", "Жжёт"], ["periodic", "Периодически, волнами"]] },
            { id: "temp", q: "Температура?", o: [["no", "Нормальная"], ["sub", "До 38"], ["high", "38 и выше"], ["unknown", "Не мерил"]] },
            { id: "extra", q: "Что ещё заметил?", o: [["none", "Ничего особенного"], ["weak", "Слабость и озноб"], ["appetite", "Пропал аппетит"], ["worse", "За сутки стало хуже"]] }
        ]
    };

    function quizTopicDef(id) {
        for (var i = 0; i < QUIZ_TOPICS.length; i++) if (QUIZ_TOPICS[i].id === id) return QUIZ_TOPICS[i];
        return null;
    }

    function quizTopicName(id) {
        var t = quizTopicDef(id);
        return t ? t.name : "";
    }

    function quizFindQ(topic, qid) {
        var qs = QUIZ_Q[topic] || [], i;
        for (i = 0; i < qs.length; i++) if (qs[i].id === qid) return qs[i];
        return null;
    }

    function quizOptOf(q, v) {
        if (!q) return null;
        for (var i = 0; i < q.o.length; i++) if (q.o[i][0] === v) return q.o[i];
        return null;
    }

    function quizPath(topic, ans) {
        var qs = QUIZ_Q[topic] || [], out = [], i, q;
        for (i = 0; i < qs.length; i++) {
            q = qs[i];
            if (!q) continue;
            if (q.when && !q.when(ans || {})) continue;
            out.push(q);
        }
        return out;
    }

    function quizWhy(topic, a, ids) {
        var parts = [], i, q, opt;
        for (i = 0; i < ids.length; i++) {
            q = quizFindQ(topic, ids[i]);
            opt = quizOptOf(q, a[ids[i]]);
            if (opt) parts.push("«" + opt[1].toLowerCase() + "»");
        }
        return parts.join(" · ");
    }

    function quizFlags(topic, a) {
        var f = [];
        function add(t, w) { f.push({ title: t, why: w }); }
        if (topic === "head") {
            if (a.char === "thunder") add("Внезапная самая сильная боль", "Боль как удар — срочно исключают сосудистую катастрофу.");
            if (a.neck === "stiff" && (a.temp === "high" || a.temp === "sub")) add("Температура и жёсткая шея", "Такое сочетание — повод срочно исключить менингит.");
            else if (a.neck === "stiff") add("Жёсткая шея", "Голова не наклоняется — это срочно проверяет врач.");
        }
        if (topic === "belly") {
            if (a.stool === "blood") add("Кровь или чёрный стул", "Возможное внутреннее кровотечение.");
            if (a.nausea === "blood") add("Кровь в рвоте", "Нужна скорая помощь, не ждите.");
            if (a.where === "lowright" && (a.temp === "high" || a.temp === "sub")) add("Боль справа внизу и температура", "Нужно срочно исключить аппендицит.");
        }
        if (topic === "anxiety") {
            if (a.chest === "press" || a.chest === "radiate") add("Боль в груди с отдачей", "Проверяется как сердечная боль, не откладывая.");
            if (a.self === "now") add("Мысли о вреде себе", "С этим нельзя оставаться одному — позвоните прямо сейчас.");
        }
        if (topic === "fatigue") {
            if (a.breath === "rest") add("Одышка в покое", "Требует срочной оценки сердца и крови.");
            if (a.temp === "high") add("Высокая температура", "Выше 38 — повод для очного осмотра.");
        }
        if (topic === "other") {
            if (a.area === "chest" && (a.chest === "press" || a.chest === "radiate")) add("Боль в груди с отдачей", "Проверяется как сердечная боль, не откладывая.");
            if (a.throat === "bad") add("Трудно глотать", "Может мешать дышать — нужен врач срочно.");
            if (a.urine === "blood") add("Кровь в моче", "Нужен срочный осмотр уролога.");
            if (a.temp === "high" && a.area === "chest") add("Высокая температура при боли в груди", "Сочетание требует скорой.");
        }
        return f;
    }

    function quizDirs(topic, a) {
        var list = [], out = [];
        function add(score, title, spec, ids, note, now, when) {
            if (!(score > 0)) return;
            list.push({
                score: score, title: title, spec: spec,
                because: quizWhy(topic, a, ids), note: note, now: now, when: when
            });
        }
        if (topic === "head") {
            add((a.char === "press" ? 4 : 0) + (a.where === "back" || a.where === "forehead" ? 2 : 0) +
                (a.worse === "stress" ? 2 : 0) + (a.worse === "move" ? 1 : 0) + (a.temp === "no" ? 1 : 0),
                "Головная боль напряжения", "Невролог · терапевт", ["char", "where", "worse"],
                "Картина ближе к напряжению мышц шеи и головы, чем к сосудистому приступу.",
                "Сон, вода, разгрузка шеи. Обезболивающее — по инструкции.",
                "Если держится больше 3 дней или возвращается 2 раза в неделю.");
            add((a.char === "throb" ? 4 : 0) + (a.worse === "light" ? 2 : 0) +
                (a.nausea === "yes" || a.nausea === "vomit" || a.nausea === "light" ? 3 : 0) +
                (a.where === "temple" ? 1 : 0),
                "Мигренеподобный приступ", "Невролог", ["char", "nausea", "worse"],
                "Пульсирующая боль со светом и тошнотой — типичный рисунок мигрени.",
                "Тихая тёмная комната, прохладный компресс, покой.",
                "Если приступы повторяются или не снимаются обычным средством.");
            add((a.temp === "sub" || a.temp === "high" ? 3 : 0) + (a.where === "forehead" ? 2 : 0) +
                (a.worse === "move" ? 1 : 0),
                "Синусит или простуда", "Терапевт · ЛОР", ["temp", "where", "nausea"],
                "Температура и тяжесть в области лба и глаз чаще идут от воспаления пазух.",
                "Питьё, промывание носа, отдых.",
                "Температура выше 38,5 держится 3 дня или боль в лице усиливается.");
        }
        if (topic === "belly") {
            add((a.char === "colic" ? 4 : 0) + (a.stool === "loose" ? 3 : 0) + (a.where === "navel" ? 2 : 0) +
                (a.dur === "h" || a.dur === "d" ? 1 : 0),
                "Кишечная колика", "Терапевт · гастроэнтеролог", ["char", "stool", "where"],
                "Схватки и жидкий стул обычно говорят о реакции кишечника.",
                "Питьё малыми порциями, щадящая еда, наблюдение.",
                "Боль не утихает 6 часов или появляется кровь.");
            add((a.char === "burn" ? 4 : 0) + (a.where === "upper" ? 3 : 0) + (a.food === "fatty" ? 2 : 0) +
                (a.food === "after" ? 1 : 0) + (a.dur === "w" || a.dur === "m" ? 1 : 0),
                "Гастрит или рефлюкс", "Гастроэнтеролог", ["char", "where", "food"],
                "Жжение сверху и связь с едой — картина раздражения слизистой.",
                "Дробно, без жирного и острого. Не ложиться сразу после еды.",
                "Боль повторяется больше недели или мешает есть.");
            add((a.stool === "loose" ? 3 : 0) + (a.nausea === "yes" || a.nausea === "vomit" ? 3 : 0) +
                (a.temp === "sub" || a.temp === "high" ? 2 : 0) + (a.dur === "h" ? 1 : 0),
                "Пищевое отравление", "Терапевт", ["nausea", "stool", "temp"],
                "Тошнота, жидкий стул и температура складываются в кишечную инфекцию.",
                "Вода с электролитами, покой, лёгкая еда.",
                "Не удерживается вода, температура выше 38,5 или кровь в стуле.");
            add((a.where === "lowright" ? 4 : 0) + (a.char === "sharp" ? 2 : 0) +
                (a.temp === "high" ? 2 : 0) + (a.dur === "h" || a.dur === "d" ? 2 : 0),
                "Хирургия — проверить живот", "Хирург · скорая", ["where", "char", "temp"],
                "Боль справа внизу с температурой требует исключить аппендицит.",
                "Не есть, не пить, не греть живот. Ехать в приёмное.",
                "Сейчас.");
        }
        if (topic === "sleep") {
            add((a.kind === "fall" ? 3 : 0) + (a.hours === "lt5" ? 3 : 0) + (a.mood === "ok" ? 1 : 0),
                "Нарушение гигиены сна", "Терапевт · сомнолог", ["kind", "hours"],
                "Поздний экран и плавающий режим чаще всего ломают засыпание.",
                "Фиксированное время подъёма, час без экрана, прохладная комната.",
                "Через 2 недели режима сон не наладился.");
            add((a.kind === "wake" || a.kind === "early" ? 2 : 0) +
                (a.mood === "low" || a.mood === "anxious" || a.mood === "noforce" ? 3 : 0) +
                (a.dur === "m" || a.dur === "y" ? 2 : 0) + (a.day === "broken" ? 1 : 0),
                "Бессонница на фоне стресса", "Психотерапевт · сомнолог", ["kind", "mood", "dur"],
                "Пробуждения и тревожный фон говорят о перегруженной нервной системе.",
                "Дневник сна, дыхание на выдохе 6 секунд, не лежать в кровати днём.",
                "Дольше месяца или сон мешает работе и настроению.");
            add((a.snore === "stop" ? 6 : 0) + (a.snore === "yes" ? 3 : 0) +
                (a.day === "sleepy" || a.day === "nap" ? 3 : 0) + (a.hours === "7plus" ? 1 : 0),
                "Апноэ во сне", "Сомнолог", ["snore", "day", "hours"],
                "Храп с остановками дыхания и дневная сонливость — повод проверить дыхание во сне.",
                "Спать на боку, не пить алкоголь вечером.",
                "Остановки дыхания заметил близкий — к сомнологу.");
        }
        if (topic === "anxiety") {
            add((a.freq === "daily" || a.freq === "constant" ? 3 : 0) + (a.dur === "m" || a.dur === "y" ? 2 : 0) +
                (a.sleep === "wake" || a.sleep === "short" ? 2 : 0) + (a.body === "muscle" ? 1 : 0),
                "Тревожное расстройство", "Психотерапевт", ["freq", "body", "dur"],
                "Постоянная тревога с телесным напряжением и плохим сном — рабочая версия для специалиста.",
                "Дыхание 4–6, меньше кофе, одна прогулка в день.",
                "Почти каждый день дольше 2 недель.");
            add((a.freq === "attacks" ? 6 : 0) + (a.body === "heart" ? 3 : 0) + (a.body === "breath" ? 2 : 0) +
                (a.chest === "press" || a.chest === "radiate" ? 1 : 0),
                "Панические атаки", "Психотерапевт · психиатр", ["freq", "body", "chest"],
                "Приступы с сердцебиением и нехваткой воздуха — типичная картина паники.",
                "Не бежать от ощущений: ровный длинный выдох, назвать 5 предметов вокруг.",
                "Приступы повторяются или появляется страх выходить.");
            add((a.dur === "d" || a.dur === "w" ? 3 : 0) + (a.body === "muscle" ? 2 : 0) +
                (a.freq === "episodes" ? 1 : 0) + (a.sleep === "fall" ? 1 : 0),
                "Перегрузка и стресс", "Психолог · терапевт", ["dur", "body"],
                "Короткая длительность и связь с нагрузкой больше похожи на реакцию на стресс.",
                "Сон, паузы, снизить нагрузку хотя бы на день.",
                "Не проходит 2 недели или появляется в покое.");
        }
        if (topic === "fatigue") {
            add((a.sleep === "lt5" ? 4 : 0) + (a.sleep === "5to7" ? 2 : 0) + (a.kind === "evening" ? 2 : 0) +
                (a.dur === "d" || a.dur === "w" ? 1 : 0),
                "Недосып и перегрузка", "Терапевт", ["sleep", "kind", "dur"],
                "Мало сна и много нагрузки объясняют усталость без других симптомов.",
                "7–9 часов сна, короткая прогулка, паузы в работе.",
                "Сон налажен 2 недели, а сил не прибавилось.");
            add((a.breath === "load" ? 4 : 0) + (a.weight === "lost" ? 2 : 0) + (a.mood === "low" ? 1 : 0) +
                (a.dur === "m" || a.dur === "y" ? 1 : 0),
                "Анемия или дефицит железа", "Терапевт · гематолог", ["breath", "weight"],
                "Одышка при нагрузке и потеря веса — повод проверить кровь на гемоглобин и железо.",
                "Не начинать железо без анализа. Записать эпизоды слабости.",
                "Одышка в покое или обморок — срочно.");
            add((a.weight === "gained" ? 4 : 0) + (a.mood === "low" ? 2 : 0) +
                (a.temp === "sub" ? 1 : 0) + (a.kind === "all" ? 2 : 0),
                "Щитовидная железа", "Эндокринолог", ["weight", "kind", "temp"],
                "Вес изменился без усилий вместе с упадком сил — частая картина у эндокринолога.",
                "Записать вес и пульс за неделю.",
                "Изменения веса продолжаются месяц.");
            add((a.temp === "sub" || a.temp === "high" ? 4 : 0) + (a.dur === "d" || a.dur === "w" ? 2 : 0) +
                (a.kind === "all" ? 1 : 0),
                "Инфекция или воспаление", "Терапевт", ["temp", "dur"],
                "Температура и разбитость могут быть вялотекущим воспалением.",
                "Покой, питьё, термометрия утром и вечером.",
                "Температура выше 38 или держится неделю.");
        }
        if (topic === "other") {
            if (a.area === "chest") {
                add(3 + (a.chest === "press" || a.chest === "radiate" ? 5 : 0),
                    "Сердце и сосуды", "Скорая · кардиолог", ["chest", "char"],
                    "Давление в груди с отдачей — признак, который проверяют в первую очередь.",
                    "Не ждать и не ехать за рулём. Вызвать скорую.",
                    "Сейчас, особенно при холоде и потливости.");
                add((a.char === "sharp" ? 3 : 0) + (a.temp === "no" ? 1 : 0),
                    "Мышцы грудной клетки", "Терапевт", ["char", "temp"],
                    "Колет при вдохе и движении, без отдачи — чаще мышечная боль.",
                    "Покой, тепло, не поднимать тяжёлое.",
                    "Боль усиливается 2 дня.");
            } else if (a.area === "back") {
                add(2,
                    "Мышцы спины", "Терапевт · невролог", ["char", "dur"],
                    "Ноющая боль без температуры обычно мышечная.",
                    "Движение по силам, не лежать сутками, тепло.",
                    "Боль отдаёт в ногу, есть онемение или слабость.");
                add((a.urine === "blood" ? 6 : 0) + (a.urine === "often" ? 3 : 0) + (a.temp !== "no" ? 1 : 0),
                    "Почки", "Терапевт · уролог", ["urine", "temp"],
                    "Боль в пояснице с мочевыми симптомами требует проверки почек.",
                    "Питьё, записать цвет мочи, не терпеть.",
                    "Кровь в моче или температура — срочно.");
            } else if (a.area === "throat") {
                add((a.temp === "sub" || a.temp === "high" ? 2 : 0) + (a.throat === "swallow" || a.throat === "bad" ? 3 : 0),
                    "Ангина или ОРВИ", "Терапевт · ЛОР", ["throat", "temp"],
                    "Температура и боль при глотании — типичный инфекционный рисунок горла.",
                    "Тёплое питьё, покой, не разговаривать много.",
                    "Трудно глотать слюну или температура выше 38,5 три дня.");
                add(2, "Раздражение горла", "Терапевт", ["char", "dur"],
                    "Без температуры и гнойного налёта чаще это раздражение от сухого воздуха или голоса.",
                    "Увлажнить воздух, тёплое питьё, голосовой покой.",
                    "Боль держится больше недели.");
            } else {
                add((a.itch === "rash" || a.itch === "strong" ? 4 : 0) + 2,
                    "Аллергия или дерматит", "Дерматолог · терапевт", ["itch", "dur"],
                    "Зуд и сыпь после контакта — реакция кожи на раздражитель.",
                    "Убрать новый крем или еду, прохладный душ, не чесать.",
                    "Сыпь быстро растёт или отёк лица и губ — срочно.");
                add((a.itch === "dry" ? 3 : 0) + 1,
                    "Сухость кожи", "Дерматолог", ["itch", "temp"],
                    "Сухость без сыпи чаще связана с уходом и воздухом.",
                    "Мягкое увлажнение без отдушек, не мыться горячим.",
                    "Появляются трещины или мокнутие.");
            }
        }
        list.sort(function (x, y) { return y.score - x.score; });
        var i;
        for (i = 0; i < list.length && out.length < 3; i++) out.push(list[i]);
        if (out.length < 2) {
            var fb = {
                score: 0, title: "Плановый разбор у терапевта", spec: "Терапевт",
                because: quizWhy(topic, a, ["dur"]),
                note: "Для точного направления нужен осмотр, но начать стоит с терапевта.",
                now: "Записать ответы и что изменилось за сутки.",
                when: "Если станет хуже или не пройдёт за 2–3 дня."
            };
            if (!out.length || out[0].title !== fb.title) out.push(fb);
        }
        return out;
    }

    function quizAnswerList(topic, ans) {
        var path = quizPath(topic, ans), out = [], i, q, opt;
        for (i = 0; i < path.length; i++) {
            q = path[i];
            opt = quizOptOf(q, ans[q.id]);
            if (!opt) continue;
            out.push({ qid: q.id, q: q.q, v: opt[0], a: opt[1] });
        }
        return out;
    }

    function normExam(raw) {
        var o = objOf(raw), id = String(o.id || ""), date = String(o.date || ""), topic = String(o.topic || "");
        if (!ID_RE.test(id) || !DATE_RE.test(date) || !QUIZ_Q[topic]) return null;
        var answers = [], arr = arrOf(o.answers), i, x, a, qid, q, v, lab;
        for (i = 0; i < arr.length && answers.length < 14; i++) {
            x = objOf(arr[i]);
            qid = String(x.qid || ""); q = String(x.q || ""); v = String(x.v || ""); lab = String(x.a || "");
            if (!/^[a-z0-9_]{1,24}$/.test(qid) || !q || q.length > 180) continue;
            if (!v || v.length > 24 || !lab || lab.length > 90) continue;
            answers.push({ qid: qid, q: q.slice(0, 180), v: v, a: lab.slice(0, 90) });
        }
        if (!answers.length) return null;
        var res = objOf(o.result), dirs = [], flags = [], j, d, f, src;
        src = arrOf(res.directions);
        for (j = 0; j < src.length && dirs.length < 3; j++) {
            d = objOf(src[j]);
            if (!d.title) continue;
            dirs.push({
                title: String(d.title).slice(0, 90),
                spec: String(d.spec || "").slice(0, 90),
                because: String(d.because || "").slice(0, 220),
                note: String(d.note || "").slice(0, 220),
                now: String(d.now || "").slice(0, 220),
                when: String(d.when || "").slice(0, 220)
            });
        }
        src = arrOf(res.flags);
        for (j = 0; j < src.length && flags.length < 4; j++) {
            f = objOf(src[j]);
            if (!f.title) continue;
            flags.push({ title: String(f.title).slice(0, 90), why: String(f.why || "").slice(0, 200) });
        }
        return {
            id: id, date: date, at: num(o.at, 0) || Date.now(),
            topic: topic, topicName: quizTopicName(topic),
            answers: answers,
            result: { directions: dirs, flags: flags, selfHarm: res.selfHarm === true }
        };
    }

    function quizStats(exams) {
        var map = {}, top = "", topN = 0, i, j, t, last = "";
        for (i = 0; i < exams.length; i++) {
            if (exams[i].date > last) last = exams[i].date;
            var ds = arrOf(exams[i].result && exams[i].result.directions);
            for (j = 0; j < ds.length; j++) {
                t = String(ds[j].title || "");
                if (!t) continue;
                map[t] = (map[t] || 0) + 1;
                if (map[t] > topN) { topN = map[t]; top = t; }
            }
        }
        return { count: exams.length, top: top, topCount: topN, last: last };
    }

    function quizPlural(n, one, few, many) {
        n = Math.abs(Number(n) || 0) % 100;
        if (n >= 11 && n <= 14) return many;
        n = n % 10;
        if (n === 1) return one;
        if (n >= 2 && n <= 4) return few;
        return many;
    }

    /* ---------- действия опросника ---------- */

    function quizStart(topic) {
        if (!QUIZ_Q[topic]) return;
        UI.quiz = { topic: topic, step: 0, answers: {}, result: null };
        click(520);
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    function quizAnswer(qid, v) {
        var q = UI.quiz || {}, topic = q.topic, qs = quizPath(topic, q.answers), cur = qs[q.step], opt;
        if (!cur || cur.id !== qid) return;
        opt = quizOptOf(cur, v);
        if (!opt) return;
        q.answers[qid] = v;
        q.step = q.step + 1;
        click(480);
        if (q.step >= quizPath(topic, q.answers).length) quizFinish();
        else { DOM.lastHtml = ""; render(); quizScrollTop(); }
    }

    function quizBack() {
        var q = UI.quiz || {}, topic = q.topic;
        if (q.step > 0) {
            q.step = q.step - 1;
            delete q.answers[quizPath(topic, q.answers)[q.step].id];
            q.result = null;
        }
        click(400);
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    function quizRestart(topic) {
        topic = topic || (UI.quiz && UI.quiz.topic) || "";
        if (topic && QUIZ_Q[topic]) quizStart(topic);
        else {
            UI.quiz = { topic: "", step: 0, answers: {}, result: null };
            DOM.lastHtml = "";
            render();
            quizScrollTop();
        }
    }

    function quizFinish() {
        var q = UI.quiz, topic = q.topic, ans = q.answers;
        var flags = quizFlags(topic, ans), dirs = quizDirs(topic, ans);
        var self = topic === "anxiety" && ans.self === "now";
        var res = { directions: dirs, flags: flags, selfHarm: self };
        q.result = res;
        var exam = {
            id: makeId("ex"), date: todayStr(), at: Date.now(),
            topic: topic, answers: quizAnswerList(topic, ans), result: res
        };
        try {
            var st = normalizeState(getState());
            st.exams.unshift(exam);
            commit(st);
        } catch (e) { /* результат всё равно покажем */ }
        click(660);
        sound("burst");
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    /* ---------- разметка «Состояния» ---------- */

    function quizProgressHtml(step, total) {
        var pct = total ? Math.min(100, Math.round((step + 1) / total * 100)) : 0;
        return '<div class="h2q-prog" aria-hidden="true"><i style="width:' + pct + '%"></i></div>';
    }

    /* Каждый шаг опросника начинается сверху: иначе после длинного
       результата следующий вопрос открывается «под шапкой». */
    function quizScrollTop() {
        try {
            var panel = panelEl();
            var node = panel && panel.querySelector ? panel.querySelector(".h2q-pane") : null;
            if (!node || !node.getBoundingClientRect) return;
            var reduce = false;
            try { reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); } catch (e) {}
            // Скроллим к панели раздела, а не к самому вопросу: так над ним
            // остаются вкладки, и шапка не режет карточку на полуслове.
            var anchor = panel && panel.getBoundingClientRect ? panel : node;
            var y = anchor.getBoundingClientRect().top + (window.pageYOffset || 0) - 84;
            if (y < 0) y = 0;
            if (window.scrollTo) window.scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
        } catch (e2) {}
    }

    function quizStartHtml(st) {
        var exams = arrOf(st.exams), stats = quizStats(exams), h = [], i, t;
        h.push('<div class="h2-card h2q-start h2q-pane">');
        h.push('<div class="h2q-ask">Что беспокоит?</div>');
        h.push('<div class="h2q-hint">Несколько коротких вопросов. В конце — вероятные направления и когда идти к врачу. Диагноз не ставлю.</div>');
        h.push('<div class="h2q-grid">');
        for (i = 0; i < QUIZ_TOPICS.length; i++) {
            t = QUIZ_TOPICS[i];
            h.push('<button type="button" class="h2q-tile" data-act="quiz-start" data-topic="' + esc(t.id) + '">' +
                '<span class="h2q-ico">' + (QUIZ_ICONS[t.id] || "") + '</span>' +
                '<span class="h2q-tl">' + esc(t.name) + '</span>' +
                '<span class="h2q-th">' + esc(t.hint) + '</span></button>');
        }
        h.push('</div>');
        if (exams.length) {
            h.push('<div class="h2q-stats">');
            h.push('<div class="h2q-stat"><b>' + exams.length + '</b><span>ОСМОТРОВ</span></div>');
            h.push('<div class="h2q-stat"><b>' + esc(stats.top ? stats.top : "—") + '</b><span>ЧАЩЕ ВСЕГО</span></div>');
            h.push('<div class="h2q-stat"><b>' + esc(stats.last ? fmtDay(stats.last) : "—") + '</b><span>ПОСЛЕДНИЙ</span></div>');
            h.push('</div>');
            h.push('<button type="button" class="h2q-link" data-act="htab" data-tab="HISTORY">ИСТОРИЯ ОСМОТРОВ →</button>');
        }
        h.push('</div>');
        h.push(disclaimerHtml());
        return h.join("");
    }

    function quizQuestionHtml(st, q) {
        var path = quizPath(q.topic, q.answers), step = Math.min(q.step, path.length - 1);
        var cur = path[step], h = [], i, o;
        h.push('<div class="h2-card h2q-pane">');
        h.push('<div class="h2q-top"><span class="h2q-topic">' + esc(quizTopicName(q.topic)) + '</span>' +
            '<span class="h2q-step">вопрос ' + (step + 1) + ' из ' + path.length + '</span></div>');
        h.push(quizProgressHtml(step, path.length));
        h.push('<div class="h2q-q">' + esc(cur.q) + '</div>');
        h.push('<div class="h2q-opts">');
        for (i = 0; i < cur.o.length; i++) {
            o = cur.o[i];
            h.push('<button type="button" class="h2q-opt" data-act="quiz-answer" data-q="' + esc(cur.id) + '" data-v="' + esc(o[0]) + '">' +
                '<span>' + esc(o[1]) + '</span><span class="a">→</span></button>');
        }
        h.push('</div>');
        h.push('<div class="h2q-foot">');
        h.push('<button type="button" class="h2q-back" data-act="quiz-back"' + (q.step ? "" : " disabled") + '>← НАЗАД</button>');
        h.push('<span class="h2-micro">ОДИН ВАРИАНТ</span>');
        h.push('</div>');
        h.push('</div>');
        h.push(disclaimerHtml());
        return h.join("");
    }

    function quizDirHtml(d) {
        var h = [];
        h.push('<div class="h2q-dir">');
        h.push('<div class="h2q-dir-h"><span class="h2q-dir-t">' + esc(d.title) + '</span><span class="h2q-dir-spec">' + esc(d.spec) + '</span></div>');
        if (d.because) h.push('<div class="h2q-lbl">ПОЧЕМУ ТАК</div><div class="h2q-txt">' + esc(d.because) + '</div>');
        if (d.note) h.push('<div class="h2q-txt dim">' + esc(d.note) + '</div>');
        if (d.now) h.push('<div class="h2q-lbl">СЕЙЧАС</div><div class="h2q-txt">' + esc(d.now) + '</div>');
        if (d.when) h.push('<div class="h2q-lbl">КОГДА К ВРАЧУ</div><div class="h2q-txt">' + esc(d.when) + '</div>');
        h.push('</div>');
        return h.join("");
    }

    function quizResultHtml(st, q) {
        var res = q.result || {}, dirs = arrOf(res.directions), flags = arrOf(res.flags), h = [], i;
        h.push('<div class="h2q-result h2q-pane">');
        if (res.selfHarm) h.push(selfHarmHtml());
        if (flags.length) {
            h.push('<div class="h2q-urgent">');
            h.push('<div class="h2q-urgent-t">СРОЧНО К ВРАЧУ</div>');
            h.push('<div class="h2q-hint">Это не «подождать до утра». Ниже — почему.</div>');
            for (i = 0; i < flags.length; i++) {
                h.push('<div class="h2q-flag"><b>' + esc(flags[i].title) + '.</b> ' + esc(flags[i].why) + '</div>');
            }
            h.push('<div class="h2q-urgent-row"><b>112</b><span>Скорая. Не едьте за рулём сами.</span></div>');
            h.push('<button type="button" class="h2-btn h2-btn-dangerline g" data-act="show-emergency">ЭКСТРЕННЫЙ ЭКРАН</button>');
            h.push('</div>');
        }
        h.push('<div class="h2-card">');
        h.push('<div class="h2q-reshead">Вероятные направления</div>');
        h.push('<div class="h2q-ressub">' + esc(quizTopicName(q.topic)) + ' · ' + esc(fmtDay(todayStr())) + '</div>');
        h.push('<div class="h2q-hint">По ответам видно, к какому врачу идти и что проверить в первую очередь.</div>');
        for (i = 0; i < dirs.length; i++) h.push(quizDirHtml(dirs[i]));
        h.push('<div class="h2-row" style="margin-top:10px;">');
        h.push('<button type="button" class="h2-btn h2-btn-main g" data-act="quiz-restart" data-topic="' + esc(q.topic) + '">ПРОЙТИ ЗАНОВО</button>');
        h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="quiz-topics">ДРУГАЯ ТЕМА</button>');
        h.push('</div>');
        h.push('<button type="button" class="h2q-link" data-act="htab" data-tab="HISTORY">ОТКРЫТЬ ИСТОРИЮ ОСМОТРОВ →</button>');
        h.push('<div class="h2-note">Осмотр сохранён в историю. Ответы можно посмотреть позже.</div>');
        h.push('</div>');
        h.push(disclaimerHtml());
        h.push('</div>');
        return h.join("");
    }

    function stateTabHtml(st) {
        var q = UI.quiz || {};
        if (q.result) return quizResultHtml(st, q);
        if (q.topic && QUIZ_Q[q.topic]) return quizQuestionHtml(st, q);
        return quizStartHtml(st);
    }

    /* ---------- осмотры в истории ---------- */

    function examHistoryHtml(st) {
        var exams = arrOf(st.exams), stats = quizStats(exams), h = [], i, j, ex, dirs, ans;
        h.push('<div class="h2-card">');
        h.push('<div class="h2q-top"><span class="h2q-topic">осмотры</span><span class="h2q-step">' +
            (exams.length ? "в журнале: " + exams.length : "пока пусто") + '</span></div>');
        if (!exams.length) {
            h.push('<div class="h2-empty">Здесь появятся пройденные разборы: дата, ответы и направления.</div>');
            h.push('<div class="h2-row"><button type="button" class="h2-btn h2-btn-main g" data-act="htab" data-tab="STATE">НАЧАТЬ РАЗБОР</button></div>');
        } else {
            h.push('<div class="h2q-stats">');
            h.push('<div class="h2q-stat"><b>' + stats.count + '</b><span>' + quizPlural(stats.count, "ОСМОТР", "ОСМОТРА", "ОСМОТРОВ") + '</span></div>');
            h.push('<div class="h2q-stat"><b>' + esc(stats.top || "—") + '</b><span>ЧАЩЕ ВСЕГО · ' + stats.topCount + ' ' + quizPlural(stats.topCount, "РАЗ", "РАЗА", "РАЗ") + '</span></div>');
            h.push('<div class="h2q-stat"><b>' + esc(stats.last ? fmtDay(stats.last) : "—") + '</b><span>ПОСЛЕДНИЙ</span></div>');
            h.push('</div>');
            for (i = 0; i < exams.length && i < 12; i++) {
                ex = exams[i];
                dirs = arrOf(ex.result && ex.result.directions);
                h.push('<details class="h2q-exam"><summary>');
                h.push('<span class="h2q-exam-d">' + esc(fmtDay(ex.date)) + '</span>');
                h.push('<span class="h2q-exam-t">' + esc(ex.topicName) + '</span>');
                h.push('<span class="h2q-exam-r">');
                for (j = 0; j < dirs.length; j++) h.push((j ? ' · ' : '') + esc(dirs[j].title));
                h.push('</span></summary>');
                h.push('<div class="h2q-exam-body">');
                ans = arrOf(ex.answers);
                for (j = 0; j < ans.length; j++) {
                    h.push('<div class="h2q-ans"><span>' + esc(ans[j].q) + '</span><b>' + esc(ans[j].a) + '</b></div>');
                }
                var fl = arrOf(ex.result && ex.result.flags);
                if (fl.length) {
                    h.push('<div class="h2q-lbl">КРАСНЫЕ ФЛАГИ</div>');
                    for (j = 0; j < fl.length; j++) h.push('<div class="h2q-flag"><b>' + esc(fl[j].title) + '.</b> ' + esc(fl[j].why) + '</div>');
                }
                for (j = 0; j < dirs.length; j++) {
                    h.push('<div class="h2q-dir h2q-dir-flat">');
                    h.push('<div class="h2q-dir-h"><span class="h2q-dir-t">' + esc(dirs[j].title) + '</span><span class="h2q-dir-spec">' + esc(dirs[j].spec || "") + '</span></div>');
                    if (dirs[j].because) h.push('<div class="h2q-txt dim">' + esc(dirs[j].because) + '</div>');
                    if (dirs[j].when) h.push('<div class="h2q-txt dim">Когда к врачу: ' + esc(dirs[j].when) + '</div>');
                    h.push('</div>');
                }
                h.push('</div></details>');
            }
        }
        h.push('</div>');
        return h.join("");
    }

    /* Сборка одной выбранной подвкладки (работает и без нашей панели:
       живые блоки index.html показываются отдельно через h2ApplyLive).
       В разметку попадает ТОЛЬКО активная подвкладка и только в одном
       месте — на вкладке не может быть чужих панелей и дублей. */
    function h2BuildHtml() {
        var st = normalizeState(getState());
        var htab = h2SubtabGet();
        var h = [];
        h.push('<style>' + kbCss() + '</style>');
        h.push(h2TabsHtml());
        h.push('<div class="h2-tabpane" data-h2-tab="' + htab + '">');
        if (htab === H2_SUBTAB.SLEEP) h.push(sleepTabHtml(st));
        else if (htab === H2_SUBTAB.STATE) h.push(stateTabHtml(st));
        else if (htab === H2_SUBTAB.HISTORY) h.push(historyTabHtml(st));
        else h.push(dataTabHtml(st));
        h.push('</div>');
        return h.join("");
    }

    /* Разметка панели: одна копия активной подвкладки. Раньше сюда же
       добавлялся h2RestructureHtml со ВСЕМИ четырьмя разделами, и в живом
       DOM после переноса «живых» блоков index.html панели оказывались на
       каждой вкладке (п.6). Сквозной экран экстренной помощи остаётся. */
    function buildHtml() {
        var h = [];
        h.push(h2BuildHtml());
        try { h.push(emergencyOverlayHtml()); } catch (e) { /* без оверлея живём */ }
        return h.join("");
    }


    function render() {
        var panel = panelEl();
        try {
            if (!panel) {
                ensurePanel();
                panel = panelEl();
            }
            if (!panel) return;
            var html = buildHtml();
            if (DOM.lastHtml === html && panel.innerHTML) return;
            DOM.lastHtml = html;
            var fresh = panelEl();
            if (fresh && fresh !== panel) {
                panel = fresh;
                bindListeners();
            }
            if (panel && typeof panel.insertBefore !== "function") {
                /* наша панель выпала из документа после перерисовки раздела */
                if (ensurePanel()) panel = panelEl();
            }
            panel.innerHTML = html;
            /* H2_WIRE_SUB3: слоты index.html показывает/прячет этот же модуль;
               делегирование на #health2-panel остаётся живым */
            try {
                h2PlacePanels(panel);
                h2ApplySubtab(panel, h2SubtabGet());
                if (KB_UI.open && panel.querySelector) {
                    var inner = panel.querySelector(".h2-kbinner");
                    if (inner && inner.classList) inner.classList.add("on");
                }
            } catch (ePlace) { }
            UI.lastRender = html;
        } catch (e) {
            try {
                if (panel) panel.innerHTML = '<div class="h2-card"><div class="h2-disc">Экран здоровья временно недоступен. Перезайдите на вкладку.</div></div>';
            } catch (e2) { }
            try { window.__h2err = e && e.stack ? e.stack : String(e); } catch (e3) { }
        }
    }

    /* ============ действия ============ */

    function toast(msg) {
        try { if (typeof window.showToast === "function") { window.showToast(msg); return; } } catch (e) {}
        try { if (window.console && window.console.log) window.console.log("[health2] " + msg); } catch (e2) {}
    }

    function click(freq) {
        try { if (typeof window.playSoftClick === "function") window.playSoftClick(freq); } catch (e) {}
    }

    function sound(name) {
        try {
            if (name === "burst" && typeof window.burstParticles === "function") window.burstParticles();
            if (name === "error" && typeof window.playGentleError === "function") window.playGentleError();
        } catch (e) {}
    }

    function confirmBox(msg) {
        try { return typeof window.confirm === "function" ? !!window.confirm(msg) : true; } catch (e) { return true; }
    }

    function openPick() {
        h2SetUiTab(H2_TAB.STATE);
        UI.tab = TAB.PICK;
        if (!UI.draft.date) UI.draft.date = todayStr();
        UI.search = "";
        UI.group = "";
        click(520);
        render();
    }

    function openPickToday() {
        var st = normalizeState(getState()), today = todayStr(), i, j, rec;
        resetDraft();
        for (i = 0; i < st.symptoms.length; i++) {
            if (st.symptoms[i].date !== today) continue;
            rec = st.symptoms[i];
            for (j = 0; j < rec.items.length; j++) {
                UI.selected[rec.items[j].sid] = { level: rec.items[j].level, duration: rec.items[j].duration, flag: rec.items[j].flag || "" };
            }
            UI.draft.memo = rec.memo || "";
            UI.draft.temp = rec.temp != null ? formatTemp(rec.temp) : "";
            UI.draft.editId = rec.id;
            break;
        }
        UI.tab = TAB.PICK;
        UI.search = "";
        UI.group = "";
        click(520);
        render();
    }

    function todayRecordId(st) {
        for (var i = 0; i < st.symptoms.length; i++) if (st.symptoms[i].date === todayStr()) return st.symptoms[i].id;
        return "";
    }

    function toggleSym(sid) {
        if (!SYM_BY_ID[sid]) return;
        if (UI.selected[sid]) delete UI.selected[sid];
        else {
            if (selectedCount() >= MAX_ITEMS) { toast("МАКСИМУМ " + MAX_ITEMS + " СИМПТОМОВ"); return; }
            UI.selected[sid] = { level: 3, duration: "d1", flag: "" };
        }
        click(540);
        render();
    }

    function removeSym(sid) {
        if (!UI.selected[sid]) return;
        delete UI.selected[sid];
        click(440);
        render();
    }

    function setSel(sid, key, value) {
        if (!UI.selected[sid]) return;
        if (key === "level") UI.selected[sid].level = intClamp(value, 1, 5, 3);
        else if (key === "duration" && DUR_MULT[value]) UI.selected[sid].duration = value;
    }

    function saveEntry() {
        var sel = selectedList(), i, temp = null, items = [], k;
        if (!sel.length) { toast("ВЫБЕРИ ХОТЯ БЫ ОДИН СИМПТОМ"); sound("error"); return; }
        var date = DATE_RE.test(UI.draft.date) && dayNum(UI.draft.date) !== null ? UI.draft.date : todayStr();
        var tempRaw = String(UI.draft.temp || "").replace(",", ".").trim();
        if (tempRaw !== "") {
            var t = num(tempRaw, null);
            if (t === null || t < 30 || t > 45) { toast("ТЕМПЕРАТУРА: ОТ 30 ДО 45"); sound("error"); return; }
            temp = Math.round(t * 10) / 10;
        }
        for (i = 0; i < sel.length; i++) {
            var d = UI.selected[sel[i]];
            items.push({ sid: sel[i], level: intClamp(d.level, 1, 5, 3), duration: DUR_MULT[d.duration] ? d.duration : "d1", flag: "" });
        }
        var st = normalizeState(getState());
        var memo = txt(String(UI.draft.memo || ""), MAX_MEMO);
        var editId = UI.draft.editId || "", updated = false;
        if (editId) {
            for (k = 0; k < st.symptoms.length; k++) {
                if (st.symptoms[k].id === editId) {
                    st.symptoms[k].items = items;
                    st.symptoms[k].memo = memo;
                    st.symptoms[k].temp = temp;
                    st.symptoms[k].at = now();
                    updated = true;
                    break;
                }
            }
        }
        if (!updated) {
            st.symptoms.unshift({ id: makeId("s"), date: date, items: items, memo: memo, temp: temp, at: now() });
        }
        var saved = commit(st);
        UI.selected = {};
        resetDraft();
        UI.tab = TAB.OVERVIEW;
        click(660);
        sound("burst");
        toast(updated ? "ЗАПИСЬ ОБНОВЛЕНА" : "ЗАПИСАНО: " + items.length);
        KB_UI.result = null;
        DOM.lastHtml = "";
        render();
    }

    function deleteEntry(id) {
        if (!ID_RE.test(String(id || ""))) return;
        if (!confirmBox("Удалить эту запись?")) return;
        var st = normalizeState(getState()), out = [], i;
        for (i = 0; i < st.symptoms.length; i++) if (st.symptoms[i].id !== id) out.push(st.symptoms[i]);
        st.symptoms = out;
        commit(st);
        DOM.lastHtml = "";
        toast("ЗАПИСЬ УДАЛЕНА");
        render();
    }

    function runAnalysis() {
        UI.lastAnalysis = analyze(getState());
        UI.tab = TAB.ANALYSIS;
        click(600);
        DOM.lastHtml = "";
        render();
    }

    function backOverview() {
        h2SetUiTab(H2_TAB.DATA);
        UI.tab = TAB.OVERVIEW;
        resetDraft();
        click(420);
        DOM.lastHtml = "";
        render();
    }

    /* ============ слушатели ============ */

    function closestAct(el) {
        var cur = el, guard = 0;
        while (cur && guard < 10) {
            if (cur.getAttribute && cur.getAttribute("data-act")) return cur;
            if (cur.parentNode === cur) break;
            cur = cur.parentNode;
            guard++;
        }
        return null;
    }

    function attr(el, name) {
        var v = el && el.getAttribute ? el.getAttribute(name) : null;
        return v == null ? "" : String(v);
    }

    function onPanelClick(ev) {
        try {
            var src = ev && (ev.target || ev.srcElement);
            var direct = src && src.getAttribute && src.getAttribute("data-act") ? src : null;
            var t = direct || closestAct(src);
            if (!t) return;
            var act = attr(t, "data-act");
            if (act === "hsub") {
                h2SubtabSet(panelEl(), attr(t, "data-sub"));
                click(520);
                DOM.lastHtml = "";
                render();
                return;
            }
            if (act === "kb-open") {
                KB_UI.open = true;
                DOM.lastHtml = "";
                render();
                return;
            }
            if (act === "kb-scroll-result") {
                try { var rel = panelEl(); var node = rel && rel.querySelector ? rel.querySelector("#kb-result") : null; if (node && node.scrollIntoView) node.scrollIntoView({ block: "start" }); } catch (e) {}
                return;
            }
            if (act === "htab") {
                h2SetUiTab(attr(t, "data-tab"));
                h2GoTab(attr(t, "data-tab"));
                click(520);
                DOM.lastHtml = "";
                render();
                return;
            }
            if (act === "hsex") {
                hvar("sex", attr(t, "data-sex"));
                return;
            }
            if (act === "hopen") {
                UI.profDraft = {};
                UI.profOpen = true;
                click(480);
                DOM.lastHtml = "";
                render();
                return;
            }
            if (act === "hclose") {
                UI.profOpen = false;
                UI.profDraft = {};
                click(440);
                DOM.lastHtml = "";
                render();
                return;
            }
            if (act === "hcal") {
                try {
                    var calCard = panelEl() && panelEl().querySelector ? panelEl().querySelector('[data-hd-card="calories"]') : null;
                    if (calCard && calCard.scrollIntoView) calCard.scrollIntoView({ block: "start", behavior: "smooth" });
                } catch (eCal) { /* якорь не обязателен */ }
                return;
            }
            if (act === "hsave") {
                saveProfileForm();
                return;
            }
            if (act === "hwater") {
                var waterNow = bumpWater(num(attr(t, "data-d"), 0));
                click(480);
                toast("ВОДА: " + waterNow + " ИЗ " + GLASS_GOAL);
                DOM.lastHtml = "";
                render();
                return;
            }
            if (act === "reload") {
                try { if (typeof window.location === "object" && window.location && typeof window.location.reload === "function") window.location.reload(); else toast("ОБНОВИ СТРАНИЦУ ВРУЧНУЮ"); } catch (eReload) { toast("ОБНОВИ СТРАНИЦУ ВРУЧНУЮ"); }
                return;
            }
            if (act === "hsteps") {
                bumpDay("steps", num(attr(t, "data-d"), 0));
                return;
            }
            if (act === "hhist") {
                UI.hist.kind = attr(t, "data-kind") || "all";
                if (UI.hist.kind === "all") { UI.hist.from = ""; UI.hist.to = ""; }
                click(500);
                DOM.lastHtml = "";
                render();
                return;
            }
            if (act === "bpsave") {
                saveBp();
                return;
            }
            if (act === "kb-group") {
                var g = attr(t, "data-group");
                KB_UI.group = /^[a-z_]{0,20}$/.test(g) ? g : "";
                click(500);
                render();
                return;
            }
            if (act === "kb-sym") { kbToggleSym(attr(t, "data-sid")); return; }
            if (act === "kb-unsym") { kbToggleSym(attr(t, "data-sid")); return; }
            if (act === "kb-temp") {
                KB_UI.temp = attr(t, "data-temp");
                KB_UI.result = null;
                click(500);
                render();
                return;
            }
            if (act === "kb-dur") {
                var dd = attr(t, "data-dur");
                KB_UI.duration = KB_UI.duration === dd ? "" : dd;
                KB_UI.result = null;
                click(500);
                render();
                return;
            }
            if (act === "kb-reset") { kbResetSel(); KB_UI.result = null; render(); return; }
            if (act === "kb-run") { kbRunNow(); return; }
            if (act === "kb-kind") {
                var kk = attr(t, "data-kind");
                KB_UI.kind = kk === "physical" || kk === "mental" ? kk : "all";
                click(500);
                render();
                return;
            }
            if (act === "hdiary") {
                UI.diaryOpen = !UI.diaryOpen;
                click(460);
                DOM.lastHtml = "";
                render();
                try {
                    var calP = byId("calories-panel");
                    if (UI.diaryOpen && calP && calP.scrollIntoView) calP.scrollIntoView({ block: "start", behavior: "smooth" });
                } catch (eDiary) { /* скролл не обязателен */ }
                return;
            }
            if (act === "quiz-start") { quizStart(attr(t, "data-topic")); return; }
            if (act === "quiz-answer") { quizAnswer(attr(t, "data-q"), attr(t, "data-v")); return; }
            if (act === "quiz-back") { quizBack(); return; }
            if (act === "quiz-restart") { quizRestart(attr(t, "data-topic")); return; }
            if (act === "quiz-topics") { quizRestart(""); return; }
            if (act === "open-pick") { openPick(); return; }
            if (act === "open-pick-today") { openPickToday(); return; }
            if (act === "open-analysis" || act === "run-analysis") { runAnalysis(); return; }
            if (act === "back-overview") { backOverview(); return; }
            if (act === "group") {
                UI.group = attr(t, "data-group");
                if (!/^[a-z]{1,20}$/.test(UI.group)) UI.group = "";
                click(500);
                render();
                return;
            }
            if (act === "toggle-sym") { toggleSym(attr(t, "data-sid")); return; }
            if (act === "remove-sym") { removeSym(attr(t, "data-sid")); return; }
            if (act === "save-entry") { saveEntry(); return; }
            if (act === "del-entry") { deleteEntry(attr(t, "data-id")); return; }
            if (act === "clear-sel") { UI.selected = {}; UI.draft.memo = ""; UI.draft.temp = ""; UI.draft.editId = ""; render(); return; }
            if (act === "show-emergency") { UI.infoOpen.emergency = true; toast("НАБЕРИ 112"); render(); return; }
            if (act === "hide-emergency") { UI.infoOpen.emergency = false; render(); return; }
        } catch (e) { /* клик не должен ломать экран */ }
    }

    function hvar(field, val) {
        var root = objOf(readRoot());
        var mod = objOf(objOf(root).modules);
        if (!root) return;
        if (!mod) {
            mod = {};
            root.modules = mod;
        }
        var m = objOf(mod.health2);
        var p = normProfile(m.profile);
        p[field] = val;
        m.profile = p;
        m.ver = STATE_VERSION;
        mod.health2 = m;
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        click(480);
        DOM.lastHtml = "";
        render();
    }

    /* Шаги живут только в профиле здоровья. Вода рисуется карточкой в
       ДАННЫХ, но пишется в общий источник калорий — bumpWater(). */
    function bumpDay(field, delta) {
        var root = objOf(readRoot());
        if (!root) return;
        var mod = objOf(objOf(root).modules);
        if (!mod) {
            mod = {};
            root.modules = mod;
        }
        var m = objOf(mod.health2);
        var p = todayProfile(root);
        var d2 = num(delta, 0);
        if (field === "steps") {
            p.steps = Math.max(0, Math.min(100000, Math.round(p.steps + d2)));
            p.stepsDate = todayStr();
        } else {
            return;
        }
        m.profile = p;
        m.ver = STATE_VERSION;
        mod.health2 = m;
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        click(480);
        toast("ШАГИ: " + p.steps);
        DOM.lastHtml = "";
        render();
    }

    function saveProfileForm() {
        var root = objOf(readRoot());
        if (!root) return;
        var mod = objOf(objOf(root).modules);
        if (!mod) {
            mod = {};
            root.modules = mod;
        }
        var m = objOf(mod.health2);
        var p = normProfile(m.profile);
        var drv = UI.profDraft || {}, dk;
        for (dk in drv) {
            if (!Object.prototype.hasOwnProperty.call(drv, dk)) continue;
            if (dk === "weight" || dk === "height" || dk === "age" || dk === "temp") p[dk] = drv[dk];
        }
        p = normProfile(p);
        UI.profDraft = {};
        UI.profOpen = false;
        var health = objOf(root.health);
        if (!health) {
            health = {};
        }
        if (p.weight) health.weight = p.weight; else delete health.weight;
        if (p.height) health.height = p.height; else delete health.height;
        if (p.age) health.age = p.age; else delete health.age;
        // The sheet may show a sex inherited from health.sex while
        // profile.sex is still empty; keep the already saved value.
        if (!p.sex && (health.sex === "m" || health.sex === "f")) p.sex = health.sex;
        if (p.sex) health.sex = p.sex; else delete health.sex;
        root.health = health;
        m.profile = p;
        m.ver = STATE_VERSION;
        mod.health2 = m;
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        click(560);
        toast("ПРОФИЛЬ СОХРАНЁН");
        DOM.lastHtml = "";
        render();
    }

    function saveBp() {
        var sys = num(UI.bpForm.sys, 0), dia = num(UI.bpForm.dia, 0), pulse = num(UI.bpForm.pulse, 0);
        if (!sys || !dia || !pulse) { toast("ЗАПОЛНИ СИСТОЛИЧЕСКОЕ, ДИАСТОЛИЧЕСКОЕ И ПУЛЬС"); return; }
        if (sys <= dia) { toast("ВЕРХНЕЕ ДАВЛЕНИЕ ДОЛЖНО БЫТЬ ВЫШЕ НИЖНЕГО"); return; }
        if (sys < 60 || sys > 260 || dia < 40 || dia > 160 || pulse < 35 || pulse > 220) { toast("ЗНАЧЕНИЯ ВЫШЛИ ЗА ДОПУСТИМЫЙ ДИАПАЗОН"); return; }
        var root = objOf(readRoot());
        if (!root) return;
        var now = new Date();
        var dateStr = now.getFullYear() + "-" + String(now.getMonth() + 1).replace(/^(\d)$/, "0$1") + "-" + String(now.getDate()).replace(/^(\d)$/, "0$1");
        var timeStr = String(now.getHours()).replace(/^(\d)$/, "0$1") + ":" + String(now.getMinutes()).replace(/^(\d)$/, "0$1");
        if (!Array.isArray(root.bpLog)) root.bpLog = [];
        root.bpLog.unshift({ ts: now.toISOString(), date: dateStr, time: timeStr, sys: Math.round(sys), dia: Math.round(dia), pulse: Math.round(pulse) });
        if (root.bpLog.length > 200) root.bpLog.length = 200;
        UI.bpForm = { sys: "", dia: "", pulse: "" };
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        click(560);
        toast("ДАВЛЕНИЕ ЗАПИСАНО");
        DOM.lastHtml = "";
        render();
    }

    function onPanelInput(ev) {
        var el = ev && (ev.target || ev.srcElement);
        if (!el || !el.getAttribute) return;
        var v = el.value == null ? "" : String(el.value);
        var kbKey = el.getAttribute("data-kbin");
        if (kbKey === "memo") { KB_UI.memo = txt(v, MAX_MEMO); return; }
        var hKey = el.getAttribute("data-hin");
        if (hKey) {
            if (hKey === "from" || hKey === "to") {
                UI.hist[hKey] = DATE_RE.test(v) ? v : "";
                DOM.lastHtml = "";
                render();
                return;
            }
            /* Поля профиля. Раньше этот случай перехватывался веткой steps
               и безусловным return ниже: UI.profDraft оставался пустым,
               поэтому «СОХРАНИТЬ» записывал старые значения. */
            if (hKey === "weight" || hKey === "height" || hKey === "age" || hKey === "temp") {
                UI.profDraft = UI.profDraft || {};
                UI.profDraft[hKey] = txt(v, 10);
                return;
            }
            var rootIn = objOf(readRoot());
            var modIn = objOf(objOf(rootIn).modules);
            if (hKey === "steps") {
                if (!rootIn) return;
                if (!modIn) { modIn = {}; rootIn.modules = modIn; }
                var mIn = objOf(modIn.health2);
                var pIn = todayProfile(rootIn);
                var sIn = num(v, 0);
                pIn.steps = sIn < 0 ? 0 : (sIn > 100000 ? 100000 : Math.round(sIn));
                pIn.stepsDate = todayStr();
                mIn.profile = pIn;
                mIn.ver = STATE_VERSION;
                modIn.health2 = mIn;
                /* Шаги тоже должны переживать перезагрузку. */
                try { if (typeof window.saveState === "function") window.saveState(); } catch (eSteps) {}
                return;
            }
            return;
        }
        var bIn = el.getAttribute("data-bpin");
        if (bIn) { UI.bpForm[bIn] = txt(v, 6); return; }
        var key = el.getAttribute("data-inp");
        if (key !== "memo" && key !== "search" && key !== "temp" && key !== "date") return;
        if (key === "search") { UI.search = txt(v, 60); renderListOnly(); return; }
        if (key === "memo") { UI.draft.memo = txt(v, MAX_MEMO); return; }
        if (key === "temp") { UI.draft.temp = txt(v, 10); return; }
        if (key === "date" && DATE_RE.test(v)) UI.draft.date = v;
    }

    function renderListOnly() {
        var active = null, caret = 0;
        try {
            var d = doc();
            if (d && d.activeElement) active = d.activeElement;
            if (active && typeof active.selectionStart === "number") caret = active.selectionStart;
        } catch (e) { active = null; }
        DOM.lastHtml = "";
        render();
        try {
            if (active && attr(active, "data-inp") === "search") {
                var again = panelEl() && panelEl().querySelector ? panelEl().querySelector('[data-inp="search"]') : null;
                if (again && again.focus) { again.focus(); if (again.setSelectionRange) again.setSelectionRange(caret, caret); }
            }
        } catch (e) {}
    }

    function onChange(ev) {
        var el = ev && (ev.target || ev.srcElement);
        if (!el || !el.getAttribute) return;
        var chk = el.getAttribute("data-kbchk");
        if (chk) { KB_UI.done[chk] = !!el.checked; return; }
        var key = el.getAttribute("data-sel");
        if (!key) return;
        setSel(attr(el, "data-sid"), key, el.value);
        click(500);
        render();
    }

    /* ============================ H2_TAB_RESTRUCTURE ============================
       РАЗДЕЛ «ЗДОРОВЬЕ»: ЧЕТЫРЕ ПОДВКЛАДКИ
       ---------------------------------------------------------------
       Раньше всё здоровье было одной длинной колонкой: сон, профиль, ЖЁЛ,
       давление и разбор симптомов шли подряд, и было непонятно, где что.
       Теперь сверху крупные плитки-кнопки (данные / сон и давление /
       состояние / история), а содержимое вкладки собирается из тех же
       панелей index.html — они просто вкладываются в обёртку.

       КАК ЭТО УСТРОЕНО:
       1) index.html получает четыре контейнера с data-h2tab-слотом
          (см. отчёт A4). Код ниже переносит существующие панели в нужный
          слот ПЕРЕД каждой перерисовкой раздела.
       2) Все обработчики (click/input/change) висят на #health2-panel, а
          панели переносятся ВНУТРЬ панели — значит делегирование переживает
          перерисовку и перенос узлов (общий предок сохраняется).
       3) Активная подвкладка хранится в state.modules.health2.subtab и
          восстанавливается после рендера.
       ========================================================================== */

    var H2_SUBTAB = { DATA: "DATA", SLEEP: "SLEEP", STATE: "STATE", HISTORY: "HISTORY" };
    var H2_SUBTAB_SLOT = { DATA: "data", SLEEP: "sleep", STATE: "state", HISTORY: "history" };

    function h2SubNormalize(v) {
        var s = String(v == null ? "" : v).toUpperCase().trim();
        if (s === H2_SUBTAB.DATA || s === H2_SUBTAB.SLEEP || s === H2_SUBTAB.STATE || s === H2_SUBTAB.HISTORY) return s;
        return "";
    }

    function h2SubRoot() {
        return objOf(readRoot());
    }

    function h2GetSubtab() {
        var r = h2SubRoot();
        var mods = objOf(r.modules);
        var m = objOf(mods.health2);
        var v = h2SubNormalize(m.subtab);
        if (!v) v = h2SubNormalize(m.uiTab);
        if (!v) v = h2SubNormalize(UI.subtab);
        return v || H2_SUBTAB.DATA;
    }

    function h2SetSubtab(tab) {
        var v = h2SubNormalize(tab) || H2_SUBTAB.DATA;
        UI.subtab = v;
        try {
            var r = readRoot();
            if (r && typeof r === "object") {
                var mods = objOf(r.modules);
                if (!r.modules || typeof r.modules !== "object" || Array.isArray(r.modules)) r.modules = mods;
                var m = objOf(mods.health2);
                if (!mods.health2 || typeof mods.health2 !== "object" || Array.isArray(mods.health2)) mods.health2 = m;
                m.subtab = v;
            }
        } catch (e) { /* состояние недоступно — вкладка живёт в памяти */ }
        return v;
    }

    function h2SlotOf(tab) {
        return "[data-h2tab-slot=\"" + (H2_SUBTAB_SLOT[tab] || "data") + "\"]";
    }

    /* =================================================================
       ЖИВАЯ РАЗМЕТКА index.html: каждый блок здоровья уже лежит в своём
       слоте <div data-h2tab-slot="...">. Модуль их НЕ переносит и не
       клонирует (раньше клонирование/перенос как раз и давали дубли на
       всех вкладках), а только показывает слот активной подвкладки.
       ================================================================= */

    var H2_LIVE_SLOTS = ["data", "sleep", "state", "history"];

    /* Дети раздела здоровья (без нашей панели). index.html складывает
       их в <div hidden data-h2tab-slot="...">, но если страница старее и
       слотов нет, каждый блок считаем блоком подвкладки ДАННЫЕ. */
    function h2LiveBlocks(sec) {
        var out = [];
        if (!sec || !sec.children) return out;
        var kids = sec.children, i;
        for (i = 0; i < kids.length; i++) {
            var el = kids[i];
            if (!el || el.id === "health2-panel") continue;
            var slot = "";
            try { slot = el.getAttribute ? String(el.getAttribute("data-h2tab-slot") || "") : ""; } catch (e) { slot = ""; }
            if (slot && H2_LIVE_SLOTS.indexOf(slot) < 0) slot = "";
            out.push({ el: el, slot: slot || "data" });
        }
        return out;
    }

    /* Прокрутка/#якорь сама по себе показывает блок — прячем его обратно:
       и CSS-классом, и атрибутом hidden, потому что :target бьёт display. */
    function h2HideBlock(el) {
        try {
            if (!el) return;
            if (el.classList && typeof el.classList.remove === "function") el.classList.remove("on");
            el.setAttribute("hidden", "");
        } catch (e) { /* без атрибутов блок просто останется видимым */ }
    }

    function h2ShowBlock(el) {
        try {
            if (!el) return;
            if (el.classList && typeof el.classList.add === "function") el.classList.add("on");
            if (el.removeAttribute) el.removeAttribute("hidden");
        } catch (e) { /* см. выше */ }
    }

    /* Права на показ/скрытие есть ровно у одного модуля — того, что
       загрузился первым. Иначе модуль, перезагруженный по второму кругу,
       перезапишет выбор человека своим состоянием из localStorage. */
    function h2ClaimVisibility() {
        try {
            if (window.__h2VisOwner && window.__h2VisOwner !== "health2") return false;
            window.__h2VisOwner = "health2";
        } catch (e) { /* нет window — показываем сами */ }
        return true;
    }

    /* Показывает блоки активной подвкладки и прячет остальные. */
    function h2ApplyLive(sec, tab) {
        if (!sec) return 0;
        if (!h2ClaimVisibility()) return 0;
        var v = h2SubNormalize(tab) || H2_SUBTAB.DATA;
        var slot = H2_SUBTAB_SLOT[v] || "data";
        var blocks = h2LiveBlocks(sec), shown = 0, i;
        for (i = 0; i < blocks.length; i++) {
            if (blocks[i].slot === slot) { h2ShowBlock(blocks[i].el); shown++; }
            else h2HideBlock(blocks[i].el);
        }
        /* Дневник питания живёт в своём слоте ниже панели. На «Данных»
           он свёрнут в одну строку и разворачивается по клику. */
        try {
            var calP = byId("calories-panel");
            var calSlot = calP && calP.parentNode;
            if (calSlot && calSlot !== sec) {
                if (v === H2_SUBTAB.DATA && UI.diaryOpen) h2ShowBlock(calSlot);
                else h2HideBlock(calSlot);
            }
        } catch (eDiary) { /* слот не обязателен */ }
        /* разделы внутри нашей панели (своя разметка .h2-subtab) */
        h2ApplySubtab(DOM.panel || null, v);
        return shown;
    }

    /* После перерисовки раздела браузер может вернуть блоку атрибут hidden
       из старой разметки — повторяем расстановку без записи в состояние. */
    function h2SyncLive() {
        try {
            var sec = byId("view-health");
            if (!sec) return 0;
            return h2ApplyLive(sec, h2GetSubtab());
        } catch (e) { return 0; }
    }

    /* Переключение подвкладки: пишет выбор в состояние, синхронизирует
       оба представления (слоты index.html и нашу разметку). */
    function h2GoTab(tab) {
        var v = h2SetSubtab(tab);
        h2ApplyLive(byId("view-health"), v);
        return v;
    }

    function h2PanelsInside(panel) {
        var map = { profile: null, sleep: null, bp: null, legacy: null };
        var profile = null, sleep = null, bp = null, legacy = null;
        try {
            profile = byId("h2-data-host");
            sleep = byId("sleep-readout");
            bp = byId("bp-chart");
            legacy = byId("h2-legacy-host");
        } catch (e) { return map; }
        function inside(el) {
            var cur = el;
            var guard = 0;
            while (cur && guard < 40) {
                if (cur === panel) return true;
                cur = cur.parentNode;
                guard++;
            }
            return false;
        }
        map.profile = profile && inside(profile) ? profile.parentNode : null;
        map.sleep = sleep && inside(sleep) ? sleep.parentNode : null;
        map.bp = bp && inside(bp) ? bp.parentNode : null;
        map.legacy = legacy && inside(legacy) ? legacy : null;
        return map;
    }

    /* Обёртки: кликабельная плитка (делегирование: data-act=hsublink) */
    function h2SubCardHtml(slot, title, inner) {
        var h = [];
        h.push('<div class="h2-card h2-subcard" data-h2subcard="' + slot + '">');
        h.push('<div class="h2-head"><span class="h2-title">' + title + '</span></div>');
        h.push('<div class="h2-subcard-body" data-h2tab-slot="' + slot + '">' + inner + '</div>');
        h.push('</div>');
        return h.join("");
    }

    function h2StateCardHtml(st) {
        var res = KB_UI.result;
        var h = [];
        h.push('<div class="h2-subcard-body" data-h2tab-slot="state">');
        h.push('<div class="h2-problem">');
        h.push('<div class="h2-title">У МЕНЯ ПРОБЛЕМА</div>');
        h.push('<div class="h2-sub">Опишите, что чувствуете: отметьте симптомы, укажите температуру и словами, что беспокоит. Система соберёт возможные варианты и подскажет, к какому врачу идти.</div>');
        h.push('<div class="h2-row h2-row-wrap">');
        h.push('<button type="button" class="h2-btn h2-btn-main" data-act="kb-open">ОТКРЫТЬ РАЗБОР СИМПТОМОВ</button>');
        if (res) h.push('<button type="button" class="h2-btn h2-btn-ghost" data-act="kb-scroll-result">К РЕЗУЛЬТАТУ</button>');
        h.push('</div>');
        if (res && res.summary) h.push('<div class="h2-note">Последний разбор: ' + esc(String(res.summary)) + '</div>');
        h.push('<div class="h2-disc-inline">Это не диагноз. Диагноз ставит врач.</div>');
        h.push('</div>');
        h.push('</div>');
        h.push(kbHtml());
        return h.join("");
    }

    function h2RestructureHtml(st) {
        var cur = h2GetSubtab();
        var out = [];
        /* ДАННЫЕ */
        out.push('<section class="h2-subtab' + (cur === H2_SUBTAB.DATA ? " on" : "") + '" data-h2tab-pane="' + H2_SUBTAB_SLOT[H2_SUBTAB.DATA] + '">');
        out.push(h2SubCardHtml("data", "ПРОФИЛЬ", '<div id="h2-data-host"></div>'));
        out.push('</section>');
        /* СОН И ДАВЛЕНИЕ */
        out.push('<section class="h2-subtab' + (cur === H2_SUBTAB.SLEEP ? " on" : "") + '" data-h2tab-pane="' + H2_SUBTAB_SLOT[H2_SUBTAB.SLEEP] + '">');
        out.push(h2SubCardHtml("sleep", "СОН", '<div id="h2-sleep-host"></div>'));
        out.push(h2SubCardHtml("bp", "ДАВЛЕНИЕ И ПУЛЬС · ГРАФИК", '<div id="h2-bp-host"></div>'));
        out.push('</section>');
        /* СОСТОЯНИЕ */
        out.push('<section class="h2-subtab' + (cur === H2_SUBTAB.STATE ? " on" : "") + '" data-h2tab-pane="' + H2_SUBTAB_SLOT[H2_SUBTAB.STATE] + '">');
        out.push(h2StateCardHtml(st));
        out.push('</section>');
        /* ИСТОРИЯ */
        out.push('<section class="h2-subtab' + (cur === H2_SUBTAB.HISTORY ? " on" : "") + '" data-h2tab-pane="' + H2_SUBTAB_SLOT[H2_SUBTAB.HISTORY] + '">');
        out.push(h2SubCardHtml("history", "ЖУРНАЛ ЗАПИСЕЙ ЗДОРОВЬЯ", '<div id="h2-legacy-host"></div>'));
        out.push('</section>');
        return out.join("") + '<div id="h2-tab-fill"></div>';
    }

    function h2Move(node, target) {
        if (!node || !target || node === target) return false;
        if (typeof node === "string") return false;
        if (!node.parentNode || !target.appendChild) return false;
        if (node.parentNode === target) return false;
        try {
            target.appendChild(node);
            return true;
        } catch (e) {
            return false;
        }
    }

    function h2PlacePanels(panel) {
        /* Сначала настоящие слоты index.html: панели уже лежат на своих
           местах, переносить их не нужно — только показать нужный слот. */
        try {
            var sec = byId("view-health");
            if (sec) {
                var live = h2LiveBlocks(sec);
                if (live.length) return h2ApplyLive(sec, h2GetSubtab());
            }
        } catch (eLive) { /* старая разметка — ниже запасной перенос */ }
        if (!panel || !panel.querySelector) return 0;
        var ins = h2PanelsInside(panel);
        var moved = 0;
        var host;
        try {
            host = panel.querySelector('[data-h2tab-slot="data"]');
            if (ins.profile && host) moved += h2Move(ins.profile, host) ? 1 : 0;
            host = panel.querySelector('[data-h2tab-slot="sleep"]');
            if (ins.sleep && host) moved += h2Move(ins.sleep, host) ? 1 : 0;
            host = panel.querySelector('[data-h2tab-slot="bp"]');
            if (ins.bp && host) moved += h2Move(ins.bp, host) ? 1 : 0;
            host = panel.querySelector('[data-h2tab-slot="history"]');
            if (ins.legacy && host) moved += h2Move(ins.legacy, host) ? 1 : 0;
        } catch (e) { return moved; }
        return moved;
    }

    function h2ApplySubtab(panel, tab) {
        /* Повторный рендер не должен каждый раз переписывать состояние
           (лишние saveState): пишем, только если выбор реально изменился. */
        var want = h2SubNormalize(tab) || H2_SUBTAB.DATA;
        var v = h2GetSubtab() === want ? want : h2SetSubtab(want);
        if (!panel || !panel.querySelectorAll) return v;
        try {
            var panes = panel.querySelectorAll('[data-h2tab-pane]');
            var i;
            for (i = 0; i < panes.length; i++) {
                var on = panes[i].getAttribute("data-h2tab-pane") === H2_SUBTAB_SLOT[v];
                panes[i].setAttribute("data-on", on ? "1" : "0");
                if (typeof panes[i].classList === "object" && panes[i].classList) {
                    panes[i].classList.toggle("on", on);
                }
            }
        } catch (e) { /* нет classList — рисуем заново */ }
        return v;
    }

    function h2SubtabCss() {
        return ".h2-subtab{display:none}.h2-subtab.on{display:block}" +
            ".h2-subcard{margin-bottom:8px}" +
            ".h2-subcard-body{display:block}" +
            ".h2-problem{border:1px solid var(--amber-dim);border-radius:10px;background:var(--bg-panel-2);padding:10px 12px;margin-bottom:8px}" +
            ".h2-problem .h2-title{color:var(--amber-bright);font-size:13px;letter-spacing:.1em;margin-bottom:4px}" +
            ".h2-row-wrap{flex-wrap:wrap;gap:6px;margin-top:8px}" +
            ".h2-disc-inline{margin-top:8px;font-size:9px;color:var(--ash-dark);line-height:1.5}" +
            ".h2-kbinner{display:none}" +
            ".h2-kbinner.on{display:block}" +
            ".h2-legacy{position:absolute;left:-9999px;top:0;width:1px;height:1px;overflow:hidden}" +
            /* блоки здоровья из index.html: показываем только слот активной
               подвкладки; :target перебиваем атрибутом hidden выше в специфичности */
            "#view-health > [data-h2tab-slot]{display:none}" +
            "#view-health > [data-h2tab-slot].on{display:block}" +
            "#view-health > [data-h2tab-slot][hidden]{display:none}";
    }


    function bindListeners() {
        if (DOM.listeners) return;
        var panel = panelEl();
        if (!panel || typeof panel.addEventListener !== "function") return;
        panel.addEventListener("click", onPanelClick, false);
        panel.addEventListener("input", onPanelInput, false);
        panel.addEventListener("change", onChange, false);
        DOM.listeners = true;
    }

    function ensurePanel() {
        /* H2_ENSURE_IN_SECTION: панель обязана жить внутри #view-health,
           иначе после перерисовки раздела человек увидит пустой экран.
           Разметку здоровья (слоты data-h2tab-slot) модуль НЕ трогает:
           она живёт в index.html и не должна повторяться на всех вкладках. */
        try {
            var d = doc();
            if (!d) return false;
            var panel = byId("health2-panel");
            var section = byId("view-health");
            if (panel && section && panel.parentNode !== section) {
                try { section.insertBefore(panel, section.firstChild || null); } catch (eMove) {
                    try { section.appendChild(panel); } catch (eMove2) {}
                }
            }
            if (panel && panel.parentNode) { DOM.panel = panel; bindListeners(); h2SyncLive(); return true; }
            if (!section || typeof d.createElement !== "function") return false;
            if (!panel) {
                panel = d.createElement("div");
                panel.id = "health2-panel";
                if (typeof section.insertBefore === "function") section.insertBefore(panel, section.firstChild || null);
                else if (typeof section.appendChild === "function") section.appendChild(panel);
            }
            if (!panel) return false;
            DOM.panel = panel;
            bindListeners();
            try { h2SyncLive(); } catch (eLive2) { /* показываем при следующем рендере */ }
            return true;
        } catch (e) { return false; }
    }

    function injectCss() {
        try {
            var d = doc();
            if (!d || !d.head) return;
            var id = "health2-css";
            if (d.getElementById && d.getElementById(id)) return;
            var st = d.createElement("style");
            st.id = id;
            st.innerHTML = CSS + kbCss();
            d.head.appendChild(st);
        } catch (e) {}
    }

    function onEnter() {
        try { injectCss(); ensurePanel(); } catch (e0) { /* ниже — рендер */ }
        try { if (!caloriesMod()) watchCalories(); } catch (eCalc) { /* без калорий живём */ }
        try { DOM.lastHtml = ""; render(); } catch (e) {}
        try { h2SyncLive(); } catch (e2) { /* показано при рендере */ }
    }

    function hookSwitchView() {
        try {
            if (typeof window.switchView !== "function" || window.switchView.__health2Hooked) return false;
            var orig = window.switchView;
            var wrapped = function (name) {
                var r = orig.apply(this, arguments);
                try { if (name === "health") onEnter(); } catch (e) {}
                return r;
            };
            wrapped.__health2Hooked = true;
            window.switchView = wrapped;
            return true;
        } catch (e) { return false; }
    }

    function closestDataView(el) {
        var cur = el, guard = 0;
        while (cur && guard < 8) {
            if (cur.getAttribute && cur.getAttribute("data-view")) return cur;
            cur = cur.parentNode;
            guard++;
        }
        return null;
    }

    function hookDockClick() {
        try {
            var d = doc();
            if (!d || !d.addEventListener) return;
            d.addEventListener("click", function (ev) {
                try {
                    var t = closestDataView(ev && (ev.target || ev.srcElement));
                    if (t && t.getAttribute("data-view") === "health") setTimeout(onEnter, 0);
                } catch (e) {}
            }, true);
        } catch (e) {}
    }

    function publicRender() {
        try { injectCss(); if (!ensurePanel()) return; render(); } catch (e) {}
    }

    function init() {
        resetDraft();
        try { injectCss(); } catch (e) {}
        try { ensurePanel(); } catch (e) {}
        try { hookSwitchView(); } catch (e) {}
        try { hookDockClick(); } catch (e) {}
        try { publicRender(); } catch (e) {}
    }

    function kbAllSymptoms() {
        var out = [], i;
        for (i = 0; i < SYMPTOMS.length; i++) out.push(SYMPTOMS[i]);
        return out;
    }

    window.Health2Module = {
        render: publicRender,
        onEnter: onEnter,
        analyze: analyze,
        normalizeState: normalizeState,
        SYMPTOMS: SYMPTOMS,
        RULES: RULES,
        RED_FLAGS: RED_FLAGS,
        GROUPS: GROUPS,
        FLAGS: FLAGS,
        DURATIONS: DURATIONS,
        addRecord: function (rec) {
            var st = normalizeState(getState()), items = [], src = arrOf(rec && rec.items), i;
            for (i = 0; i < src.length; i++) { var it = normItem(src[i]); if (it) items.push(it); }
            if (!items.length) return false;
            st.symptoms.unshift({ id: makeId("s"), date: (rec && rec.date) || todayStr(), items: items, memo: (rec && rec.memo) || "", temp: rec ? rec.temp : null, at: now() });
            commit(st);
            return true;
        },
        coachTasks: function () { return normalizeState(getState()).coachTasks.slice(); },
        openProblem: function () { openPick(); },
        ANALYZE_KB: kbAnalyze,
        CONDITIONS: kbConditionList(),
        KB_CONDITIONS: KB_CONDITIONS,
        KB_SYMPTOMS: SYMPTOMS,
        KB_SYM_GROUPS: KB_SYM_GROUPS,
        KB_TEMPS: KB_TEMPS,
        KB_PHONES: KB_PHONES,
        TEXT_FEATURES: KB_TEXT_FEATURES,
        _ui: UI,
        _kbUi: KB_UI,
        _kbHtml: kbHtml,
        _kbRun: kbRunNow,
        _probePanel: function () {
            var out = {}, d = doc(), section = byId("view-health"), panel = byId("health2-panel");
            out.doc = !!d;
            out.hasSection = !!section;
            out.hasPanel = !!panel;
            out.mounted = !!(panel && section && panel.parentNode === section);
            return out;
        },
        _buildHtml: function () { return buildHtml(); },
        _buildSummary: buildSummary,
        _getState: getState,
        _groupsHtml: kbGroupsHtml,
        _tabs: H2_TABS,
        _getUiTab: h2GetUiTab,
        DATA_TAB: H2_TAB,
        _dataTabHtml: dataTabHtml,
        _sleepTabHtml: sleepTabHtml,
        _stateTabHtml: kbHtml,
        _historyTabHtml: historyTabHtml,
        _normTab: h2TabNormalize,
        /* видимость слотов index.html и общий счётчик воды — для проверок */
        _live: {
            apply: h2ApplyLive,
            blocks: h2LiveBlocks,
            sync: h2SyncLive,
            go: h2GoTab,
            water: waterGlasses,
            bumpWater: bumpWater,
            calories: caloriesVals,
            GLASS_ML: GLASS_ML,
            GLASS_GOAL: GLASS_GOAL
        }
    };

    try {
        buildSymptoms();
        kbBuildSymptoms();
        kbEnsureConditions();
        init();
    } catch (e) {
        try { if (window.console && window.console.warn) window.console.warn("[health2] init", e); } catch (e2) {}
    }

    window.__MODULES = window.__MODULES || {};
    window.__MODULES["health2"] = true;
    function analyze(input) {
        return analyzeImpl(input);
    }

    function kbAnalyze(input, history, profile) {
        return kbAnalyzeImpl(input, history, profile);
    }
})();
