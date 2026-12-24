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

    /* ===== РАСШИРЕНИЕ БАНКА СИМПТОМОВ (v2) =====
       Новые группы: ЛОР, глаза, зубы и рот, аллергия, гормоны,
       женское и мужское здоровье, кровь, инфекции. */

    /* Температура */
    addSym("low_temp", "Температура ниже 36", "body", "temp");
    addSym("fever_3days", "Температура держится 3 дня и больше", "body", "temp");
    addSym("fever_week", "Температура держится неделю", "body", "temp");
    addSym("chills_rigors", "Озноб с дрожью", "body", "temp");
    addSym("night_fever", "К вечеру поднимается температура", "body", "temp");
    addSym("fever_unexplained", "Температура без причины", "body", "temp");

    /* Голова */
    addSym("head_back", "Болит затылок", "body", "head");
    addSym("head_morning", "Утром голова тяжелее", "body", "head");
    addSym("head_bend", "При наклоне болит сильнее", "body", "head");
    addSym("head_cough", "При кашле отдаёт в голову", "body", "head");
    addSym("head_stress", "Голова болит после стресса", "body", "head");
    addSym("aura", "Перед приступом мерцает в глазах", "body", "head");
    addSym("head_migraine_hist", "Раньше уже были мигрени", "body", "head");
    addSym("head_after_injury", "Голова болит после удара", "body", "head");

    /* Нервы / неврология */
    addSym("balance_loss", "Шатает при ходьбе", "body", "neuro");
    addSym("double_vision", "Двоится в глазах", "body", "neuro", true);
    addSym("swallow_choke", "Поперхиваюсь едой", "body", "neuro");
    addSym("face_numb", "Онемело лицо", "body", "neuro", true);
    addSym("limb_weak_trans", "Слабость в руке или ноге проходит", "body", "neuro", true);
    addSym("memory_short", "Забываю недавние события", "body", "neuro");
    addSym("word_search", "Не могу подобрать слово", "body", "neuro");
    addSym("fainting_stand", "Темнеет в глазах при вставании", "body", "neuro");
    addSym("hand_numb_night", "Ночью немеют руки", "body", "neuro");
    addSym("leg_numb", "Немеют ноги", "body", "neuro");
    addSym("tic", "Тики", "body", "neuro");
    addSym("sensitivity_loss", "Снизилась чувствительность", "body", "neuro");
    addSym("clumsy_hand", "Рука стала неловкой", "body", "neuro");
    addSym("slurred_speech", "Речь стала смазанной", "body", "neuro", true);

    /* Дыхание */
    addSym("cough_night", "Кашель усиливается ночью", "body", "resp");
    addSym("cough_long", "Кашель дольше двух недель", "body", "resp");
    addSym("cough_morning", "Кашель по утрам", "body", "resp");
    addSym("sputum_green", "Мокрота жёлтая или зелёная", "body", "resp");
    addSym("sputum_foam", "Пенистая мокрота", "body", "resp");
    addSym("breathe_cold", "Тяжело дышать на холоде", "body", "resp");
    addSym("runny_clear", "Прозрачные выделения из носа", "body", "resp");
    addSym("runny_green", "Зелёные выделения из носа", "body", "resp");
    addSym("nose_bleed", "Кровь из носа", "body", "resp");
    addSym("face_pain", "Болит лицо", "body", "resp");
    addSym("sinus_pressure_morning", "Утром давит на пазухи", "body", "resp");
    addSym("hoarse_long", "Осиплость больше двух недель", "body", "resp");
    addSym("throat_plaque", "Налёт на горле", "body", "resp");
    addSym("sneeze_fit", "Приступами чихаю", "body", "resp");

    /* Сердце и сосуды */
    addSym("chest_burn", "Жжёт в груди", "body", "cardio");
    addSym("chest_pain_breath", "Боль в груди при глубоком вдохе", "body", "cardio");
    addSym("chest_pain_move", "Боль в груди при нажатии", "body", "cardio");
    addSym("chest_discomfort", "Дискомфорт в груди", "body", "cardio");
    addSym("pulse_irregular", "Пульс перебоями", "body", "cardio");
    addSym("pulse_slow", "Пульс реже 50", "body", "cardio");
    addSym("heart_racing_rest", "Сердце колотится в покое", "body", "cardio");
    addSym("cold_extremities", "Холодные пальцы", "body", "cardio");
    addSym("leg_edema_evening", "К вечеру отекают ноги", "body", "cardio");
    addSym("vein_twist", "Видны вены, тяжесть в ногах", "body", "cardio");
    addSym("leg_pain_walk", "Ноги болят при ходьбе", "body", "cardio");
    addSym("faint_exertion", "Темнеет в глазах при нагрузке", "body", "cardio");
    addSym("dyspnea_lying", "Тяжело дышать лёжа", "body", "cardio", true);
    addSym("blood_pressure_var", "Давление скачет", "body", "cardio");

    /* Живот и ЖКТ */
    addSym("belly_low", "Болит внизу живота", "body", "gi");
    addSym("belly_left", "Болит слева в животе", "body", "gi");
    addSym("belly_left_upper", "Болит под левым ребром", "body", "gi");
    addSym("belly_cramps", "Спазмы в животе", "body", "gi");
    addSym("belly_after_food", "Боль усиливается после еды", "body", "gi");
    addSym("belly_on_empty", "Болит натощак", "body", "gi");
    addSym("nausea_morning", "Тошнит по утрам", "body", "gi");
    addSym("vomit_repeat", "Рвота повторяется", "body", "gi");
    addSym("vomit_blood", "Кровь в рвоте", "body", "gi", true);
    addSym("jaundice", "Пожелтели глаза или кожа", "body", "gi", true);
    addSym("dark_tea_urine", "Моча цвета чая", "body", "gi");
    addSym("stool_pale", "Светлый стул", "body", "gi");
    addSym("stool_mucus", "Слизь в стуле", "body", "gi");
    addSym("stool_float", "Стул плохо смывается", "body", "gi");
    addSym("gas", "Газы", "body", "gi");
    addSym("appetite_early", "Быстро наедаюсь", "body", "gi");
    addSym("swallow_lump", "Комок в горле", "body", "gi");
    addSym("hiccup", "Икота", "body", "gi");
    addSym("anal_itch", "Зуд в заднем проходе", "body", "gi");
    addSym("diarrhea_water", "Водянистый понос", "body", "gi");
    addSym("diarrhea_long", "Понос больше недели", "body", "gi");
    addSym("constipation_long", "Запор больше недели", "body", "gi");

    /* Туалет / мочеполовое */
    addSym("urine_cloudy", "Мутная моча", "body", "uro");
    addSym("urine_smell", "Резкий запах мочи", "body", "uro");
    addSym("urge", "Внезапные позывы в туалет", "body", "uro");
    addSym("nocturia", "Ночью встаю в туалет", "body", "uro");
    addSym("stream_weak", "Слабая струя", "body", "uro");
    addSym("bladder_empty", "Чувство неполного опорожнения", "body", "uro");
    addSym("flank_colic", "Резкая боль в боку волнами", "body", "uro");
    addSym("scrotum_pain", "Болит мошонка", "body", "uro", true);
    addSym("penis_discharge", "Выделения из уретры", "body", "uro");
    addSym("erection_loss", "Проблемы с эрекцией", "body", "uro");
    addSym("testicle_swell", "Опухла мошонка", "body", "uro");
    addSym("testicle_pain", "Болит яичко", "body", "uro", true);
    addSym("blood_semen", "Кровь в сперме", "body", "uro");
    addSym("urine_after_pee", "Капает после туалета", "body", "uro");

    /* Спина, суставы, мышцы */
    addSym("joint_stiff_morning", "Скованность суставов утром", "body", "skel");
    addSym("joint_crack", "Хруст в суставах", "body", "skel");
    addSym("knee_pain", "Болит колено", "body", "skel");
    addSym("hip_pain", "Болит тазобедренный сустав", "body", "skel");
    addSym("shoulder_pain", "Болит плечо", "body", "skel");
    addSym("wrist_pain", "Болит запястье", "body", "skel");
    addSym("heel_pain", "Болит пятка", "body", "skel");
    addSym("foot_pain", "Болит стопа", "body", "skel");
    addSym("hand_swell", "Отекают руки", "body", "skel");
    addSym("back_pain_night", "Спина болит ночью", "body", "skel");
    addSym("back_pain_cough", "При кашле отдаёт в спину", "body", "skel");
    addSym("leg_radiate", "Боль отдаёт в ногу", "body", "skel");
    addSym("back_stiff", "Спину не разогнуть", "body", "skel");
    addSym("muscle_cramp", "Судороги в ногах", "body", "skel");
    addSym("muscle_weak", "Мышцы слабеют", "body", "skel");
    addSym("bone_pain", "Болят кости", "body", "skel");

    /* Кожа */
    addSym("rash_small_red", "Мелкие красные точки", "body", "skin");
    addSym("rash_ring", "Кольцевидная сыпь", "body", "skin");
    addSym("rash_blister", "Пузырьки на коже", "body", "skin");
    addSym("rash_face", "Сыпь на лице", "body", "skin");
    addSym("rash_folds", "Сыпь в складках кожи", "body", "skin");
    addSym("hives", "Крапивница", "body", "skin");
    addSym("hives_acute", "Внезапные волдыри по телу", "body", "skin");
    addSym("skin_peel", "Шелушение кожи", "body", "skin");
    addSym("mole_change", "Изменилась родинка", "body", "skin", true);
    addSym("mole_new", "Появилась новая родинка", "body", "skin");
    addSym("lip_crack", "Трещины на губах", "body", "skin");
    addSym("nail_change", "Изменились ногти", "body", "skin");
    addSym("nail_fungus", "Грибок ногтей", "body", "skin");
    addSym("itch_night", "Ночью чешется сильнее", "body", "skin");

    /* Зубы и рот */
    addSym("gum_swell", "Опухла десна", "body", "dental");
    addSym("tooth_sensitive", "Зубы реагируют на холодное", "body", "dental");
    addSym("bad_breath", "Неприятный запах изо рта", "body", "dental");
    addSym("mouth_ulcer", "Язвочки во рту", "body", "dental");
    addSym("tongue_white", "Белый налёт на языке", "body", "dental");

    /* Силы и обмен */
    addSym("always_tired_wake", "Просыпаюсь уже уставшим", "body", "energy");
    addSym("no_energy_morning", "Утром совсем нет сил", "body", "energy");
    addSym("sleepy_after_eat", "Сонливость после еды", "body", "energy");
    addSym("craving_sweet", "Тянет на сладкое", "body", "energy");
    addSym("hair_dry", "Волосы сухие и ломкие", "body", "energy");
    addSym("hair_thin", "Волосы редеют", "body", "energy");
    addSym("nails_brittle", "Ногти ломаются", "body", "energy");
    addSym("low_libido", "Снижено либидо", "body", "energy");
    addSym("weight_swing", "Вес резко скачет", "body", "energy");
    addSym("craving_ice", "Тянет грызть лёд или мел", "body", "energy");

    /* Сон */
    addSym("sleep_talk", "Говорю во сне", "mind", "sleep");
    addSym("sleep_walk", "Хожу во сне", "mind", "sleep");
    addSym("sleep_paralysis", "Сонный паралич", "mind", "sleep");
    addSym("sleep_jerk", "Вздрагиваю при засыпании", "mind", "sleep");
    addSym("sleep_late", "Ложусь после двух ночи", "mind", "sleep");
    addSym("sleep_screen", "Экран перед сном", "mind", "sleep");
    addSym("sleep_shift", "Сменный график", "mind", "sleep");
    addSym("sleep_lt5h", "Сплю меньше 5 часов", "mind", "sleep");
    addSym("sleep_wake3", "Просыпаюсь по три и больше раз", "mind", "sleep");
    addSym("sleep_heartburn", "Изжога ночью", "mind", "sleep");
    addSym("sleep_dreams", "Яркие сны", "mind", "sleep");
    addSym("sleep_restless", "Ворочаюсь всю ночь", "mind", "sleep");

    /* Настроение */
    addSym("low_mood_morning", "Утром хуже, вечером легче", "mind", "mood");
    addSym("mood_reactive", "Настроение реагирует на события", "mind", "mood");
    addSym("crying_spells", "Приступы плача", "mind", "mood");
    addSym("hopeless_future", "Нет планов на будущее", "mind", "mood");
    addSym("worthlessness", "Чувство никчёмности", "mind", "mood");
    addSym("self_blame", "Вина за всё", "mind", "mood");
    addSym("low_confidence", "Не верю в себя", "mind", "mood");
    addSym("regret", "Сожалею о прошлом", "mind", "mood");
    addSym("mood_evening_better", "К вечеру становится легче", "mind", "mood");

    /* Тревога */
    addSym("worry_work", "Постоянно думаю о работе", "mind", "anx");
    addSym("worry_family", "Тревожные мысли о близких", "mind", "anx");
    addSym("panic_breath", "При панике не хватает воздуха", "mind", "anx");
    addSym("panic_tingle", "При панике немеют руки", "mind", "anx");
    addSym("panic_dizzy", "При панике кружится голова", "mind", "anx");
    addSym("panic_fear_death", "При панике страх смерти", "mind", "anx");
    addSym("avoid_crowds", "Избегаю людных мест", "mind", "anx");
    addSym("avoid_public", "Боюсь выступать при людях", "mind", "anx");
    addSym("check_door", "Перепроверяю выключенное", "mind", "anx");
    addSym("count_ritual", "Считаю или мою руки по ритуалу", "mind", "anx");
    addSym("uncontrollable_worry", "Тревога не поддаётся контролю", "mind", "anx");
    addSym("restless", "Не могу сидеть на месте", "mind", "anx");
    addSym("startle", "Пугливость", "mind", "anx");
    addSym("chest_tight_anx", "Сжимает грудь от тревоги", "mind", "anx");

    /* Эмоции и мышление */
    addSym("fog", "Туман в голове", "mind", "emo");
    addSym("overthinking", "Прокручиваю диалоги", "mind", "emo");
    addSym("irritability_loud", "Раздражают звуки и свет", "mind", "emo");
    addSym("anger_outburst", "Кричу на близких", "mind", "emo");
    addSym("shame_after", "Стыд после встреч", "mind", "emo");
    addSym("social_withdraw", "Свожу общение к минимуму", "mind", "emo");
    addSym("dissociation", "Чувство нереальности", "mind", "emo");
    addSym("memory_blackout", "Провалы после стресса", "mind", "emo");
    addSym("emotional_blunt", "Эмоций почти нет", "mind", "emo");
    addSym("emotional_swings_fast", "Настроение меняется за минуты", "mind", "emo");
    addSym("impulsivity", "Импульсивные поступки", "mind", "emo");
    addSym("aggression", "Агрессия", "mind", "emo");
    addSym("paranoid_thoughts", "Подозреваю всех", "mind", "emo");
    addSym("voices", "Слышу голоса", "mind", "emo", true);
    addSym("delusions", "Верю в то, чего нет", "mind", "emo", true);

    /* Еда */
    addSym("binge_night", "Переедаю ночью", "mind", "eat");
    addSym("binge_guilt", "Вина после еды", "mind", "eat");
    addSym("purging", "Вызываю рвоту", "mind", "eat");
    addSym("laxative_misuse", "Принимаю слабительное для похудения", "mind", "eat");
    addSym("food_calc", "Постоянно считаю калории", "mind", "eat");
    addSym("food_restrict", "Пропускаю приёмы пищи", "mind", "eat");
    addSym("food_control_lost", "Не могу остановиться в еде", "mind", "eat");
    addSym("food_obsess", "Постоянно думаю о еде", "mind", "eat");
    addSym("body_weight_check", "Постоянно взвешиваюсь", "mind", "eat");
    addSym("body_mirror", "Избегаю зеркал", "mind", "eat");
    addSym("binge_fast", "Ем очень быстро", "mind", "eat");
    addSym("food_fear", "Боюсь есть в компаниях", "mind", "eat");
    addSym("weight_anxiety", "Вес вызывает сильную тревогу", "mind", "eat");

    /* ЛОР */
    addSym("ear_itch", "Зуд в ухе", "body", "ent");
    addSym("ear_full", "Заложено ухо", "body", "ent");
    addSym("ear_hearing_loss", "Снизился слух", "body", "ent");
    addSym("ear_noise_pulse", "Пульсирующий шум в ухе", "body", "ent");
    addSym("ear_pus", "Гной из уха", "body", "ent", true);
    addSym("ear_pain_radiate", "Боль из уха отдаёт в челюсть", "body", "ent");
    addSym("tonsil_swell", "Опухли миндалины", "body", "ent");
    addSym("nose_one_side", "Заложена одна ноздря", "body", "ent");
    addSym("nasal_voice", "Гнусавый голос", "body", "ent");
    addSym("frequent_sinus", "Частые синуситы", "body", "ent");
    addSym("frequent_angina", "Частые ангины", "body", "ent");
    addSym("tonsil_stones", "Пробки в миндалинах", "body", "ent");
    addSym("throat_dry", "Сухость в горле", "body", "ent");
    addSym("throat_tickle", "Першит в горле", "body", "ent");
    addSym("ear_crack", "Щёлкает в ухе", "body", "ent");

    /* Глаза */
    addSym("eye_dry", "Сухость глаз", "body", "eye");
    addSym("eye_itch", "Зудят глаза", "body", "eye");
    addSym("eye_swell", "Отекают веки", "body", "eye");
    addSym("eye_floaters", "Мушки перед глазами", "body", "eye");
    addSym("eye_flash", "Вспышки перед глазами", "body", "eye", true);
    addSym("eye_night", "Плохо вижу в темноте", "body", "eye");
    addSym("eye_pressure", "Давит на глаза", "body", "eye");
    addSym("eye_sand", "Песок в глазах", "body", "eye");
    addSym("eye_red_pain", "Красный глаз и боль, режет свет", "body", "eye", true);
    addSym("eye_tunnel", "Туннельное зрение", "body", "eye", true);
    addSym("eye_droop", "Опустилось веко", "body", "eye");
    addSym("eye_bulge", "Выпучены глаза", "body", "eye");

    /* Аллергия */
    addSym("allergy_spring", "Аллергия весной или летом", "body", "allergy");
    addSym("allergy_dust", "Реакция на пыль", "body", "allergy");
    addSym("allergy_food", "Реакция на еду", "body", "allergy");
    addSym("allergy_meds", "Реакция на лекарства", "body", "allergy");
    addSym("allergy_insect", "Реакция на укусы насекомых", "body", "allergy");
    addSym("allergy_swell_lip", "Опухают губы", "body", "allergy", true);
    addSym("allergy_swell_tongue", "Опухает язык", "body", "allergy", true);
    addSym("allergy_swell_throat", "Сжимает горло после контакта", "body", "allergy", true);
    addSym("allergy_eye", "Слезятся и чешутся глаза", "body", "allergy");
    addSym("allergy_nose", "Заложен нос и чихание", "body", "allergy");
    addSym("rash_contact", "Сыпь после контакта", "body", "allergy");
    addSym("allergy_asthma", "Свистит дыхание после аллергена", "body", "allergy", true);
    addSym("allergy_eczema", "Атопическая кожа", "body", "allergy");
    addSym("allergy_sun", "Сыпь на солнце", "body", "allergy");
    addSym("allergy_cold", "Сыпь на холоде", "body", "allergy");
    addSym("allergy_sweat", "Зуд после пота", "body", "allergy");

    /* Гормоны и обмен */
    addSym("heat_intolerance", "Плохо переношу жару", "body", "endo");
    addSym("weight_central", "Вес растёт в области живота", "body", "endo");
    addSym("face_round", "Лицо стало круглым", "body", "endo");
    addSym("skin_striae", "Растяжки на коже", "body", "endo");
    addSym("skin_dark_neck", "Тёмные пятна на шее", "body", "endo");
    addSym("hair_excess", "Лишние волосы", "body", "endo");
    addSym("neck_swell", "Опухла передняя часть шеи", "body", "endo");
    addSym("neck_lump", "Узел в шее", "body", "endo");
    addSym("glucose_high", "Высокий сахар в крови", "body", "endo");
    addSym("glucose_low", "Низкий сахар в крови", "body", "endo");
    addSym("hunger_attacks", "Приступы голода", "body", "endo");
    addSym("shaky_hungry", "Трясёт при голоде", "body", "endo");
    addSym("edema_face_morning", "Отечность лица по утрам", "body", "endo");
    addSym("acne", "Акне", "body", "endo");
    addSym("skin_thin", "Кожа стала тонкой", "body", "endo");
    addSym("always_hot", "Постоянно жарко", "body", "endo");

    /* Женское и мужское здоровье */
    addSym("period_irregular", "Нерегулярные месячные", "body", "repro");
    addSym("period_heavy", "Обильные месячные", "body", "repro");
    addSym("period_light", "Скудные месячные", "body", "repro");
    addSym("period_clots", "Сгустки в месячных", "body", "repro");
    addSym("period_between", "Кровотечение между месячными", "body", "repro");
    addSym("pms", "ПМС", "body", "repro");
    addSym("pms_mood", "Плохое настроение перед месячными", "body", "repro");
    addSym("pms_swell", "Отёки перед месячными", "body", "repro");
    addSym("vag_discharge", "Выделения с запахом", "body", "repro");
    addSym("vag_itch", "Зуд во влагалище", "body", "repro");
    addSym("vag_pain", "Боль при половом акте", "body", "repro");
    addSym("pain_after_intercourse", "Боль после близости", "body", "repro");
    addSym("pregnancy_possible", "Возможна беременность", "body", "repro");
    addSym("pregnancy_test_pos", "Тест на беременность положительный", "body", "repro");
    addSym("menopausal", "Приливы и сухость при климаксе", "body", "repro");
    addSym("breast_lump", "Уплотнение в груди", "body", "repro", true);
    addSym("breast_pain", "Боль в молочной железе", "body", "repro");
    addSym("breast_discharge", "Выделения из соска", "body", "repro");
    addSym("nipple_retract", "Втянут сосок", "body", "repro");
    addSym("infertility", "Не получается зачать год", "body", "repro");

    /* Кровь и лимфоузлы */
    addSym("lymph_swell", "Увеличены лимфоузлы", "body", "blood");
    addSym("lymph_pain", "Болят лимфоузлы", "body", "blood");
    addSym("pale_nails", "Бледные ногти", "body", "blood");
    addSym("short_breath_stairs", "Одышка при подъёме по лестнице", "body", "blood");
    addSym("petechiae", "Точечные кровоизлияния на коже", "body", "blood", true);
    addSym("blood_clot_leg", "Опухла и болит одна нога", "body", "blood", true);
    addSym("blood_clot_chest", "Внезапная одышка и боль в груди", "body", "blood", true);
    addSym("bruise_easy", "Синяки без причины", "body", "blood");

    /* Инфекции */
    addSym("body_aches", "Ломота во всём теле", "body", "infect");
    addSym("headache_infection", "Головная боль с температурой", "body", "infect");
    addSym("rash_fever", "Сыпь с температурой", "body", "infect");
    addSym("fungus_nails", "Грибок ногтей на ногах", "body", "infect");
    addSym("fungus_feet", "Зуд и шелушение стоп", "body", "infect");
    addSym("genital_itch", "Зуд в паху", "body", "infect");
    addSym("parasites", "Подозрение на глисты", "body", "infect");
    addSym("tick_bite", "Укус клеща", "body", "infect");
    addSym("wound_red", "Рана покраснела и горячая", "body", "infect");
    addSym("wound_pus", "Гной из раны", "body", "infect");
    addSym("red_streak", "Красная полоса от раны", "body", "infect", true);
    addSym("travel_diarrhea", "Понос после поездки", "body", "infect");
    addSym("hepatitis_risk", "Контакт с желтухой", "body", "infect");
    addSym("covid_contact", "Контакт с больным COVID", "body", "infect");
    addSym("sick_contact", "Рядом болел человек", "body", "infect");
    addSym("food_bad", "Ел подозрительную еду", "body", "infect");
    addSym("pets_itch", "Зуд после контакта с животным", "body", "infect");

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
        { id: "eat", label: "ЕДА" },
        { id: "ent", label: "ЛОР" },
        { id: "eye", label: "ГЛАЗА" },
        { id: "dental", label: "ЗУБЫ И РОТ" },
        { id: "allergy", label: "АЛЛЕРГИЯ" },
        { id: "endo", label: "ГОРМОНЫ" },
        { id: "repro", label: "ЖЕНСКОЕ И МУЖСКОЕ" },
        { id: "blood", label: "КРОВЬ" },
        { id: "infect", label: "ИНФЕКЦИИ" }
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
            var t = numOrNull(o.temp);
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
    var MAX_WEIGHT_LOG = 365;

    function freshProfile() {
        return { sex: "", age: "", height: "", weight: "", temp: "", water: 0, steps: 0, waterDate: "", stepsDate: "", weightGoal: "", weightLog: [] };
    }

    function normProfile(p) {
        var o = objOf(p), outP = freshProfile(), t;
        if (o.sex === "m" || o.sex === "f") outP.sex = o.sex;
        t = numOrNull(o.age);
        outP.age = t === null || t < 1 || t > 120 ? "" : String(Math.round(t));
        t = numOrNull(o.height);
        outP.height = t === null || t < 50 || t > 260 ? "" : String(Math.round(t));
        t = numOrNull(o.weight);
        outP.weight = t === null || t < 20 || t > 350 ? "" : String(Math.round(t * 10) / 10);
        t = numOrNull(o.temp);
        outP.temp = t === null || t < 30 || t > 45 ? "" : String(Math.round(t * 10) / 10);
        outP.water = Math.round(num(o.water, 0));
        if (outP.water < 0) outP.water = 0;
        if (outP.water > 30) outP.water = 30;
        outP.steps = Math.round(num(o.steps, 0));
        if (outP.steps < 0) outP.steps = 0;
        if (outP.steps > 100000) outP.steps = 100000;
        outP.waterDate = DATE_RE.test(String(o.waterDate || "")) ? String(o.waterDate) : "";
        outP.stepsDate = DATE_RE.test(String(o.stepsDate || "")) ? String(o.stepsDate) : "";
        /* Цель по весу — необязательное число в тех же границах, что и вес. */
        t = numOrNull(o.weightGoal);
        outP.weightGoal = t === null || t < 20 || t > 350 ? "" : String(Math.round(t * 10) / 10);
        /* История замеров веса: [{d:"YYYY-MM-DD", kg:Number}], по возрастанию
           даты, без дублей (побеждает последняя запись за день). Чужие/битые
           элементы отбрасываются, старые — обрезаются, чтобы state не пух. */
        var wl = arrOf(o.weightLog), wseen = {}, wkey, wkeys = [], wi, we, wd, wk;
        for (wi = 0; wi < wl.length; wi++) {
            we = objOf(wl[wi]);
            wd = String(we.d == null ? "" : we.d);
            if (wd.length > 10) wd = wd.slice(0, 10);
            wk = numOrNull(we.kg);
            if (!DATE_RE.test(wd) || wk === null || wk < 20 || wk > 350) continue;
            wseen[wd] = Math.round(wk * 10) / 10;
        }
        for (wkey in wseen) if (Object.prototype.hasOwnProperty.call(wseen, wkey)) wkeys.push(wkey);
        wkeys.sort();
        for (wi = Math.max(0, wkeys.length - MAX_WEIGHT_LOG); wi < wkeys.length; wi++) {
            outP.weightLog.push({ d: wkeys[wi], kg: wseen[wkeys[wi]] });
        }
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

    var H2_TAB = {
        DATA: "DATA", NUTRITION: "NUTRITION", WATER: "WATER", STEPS: "STEPS",
        SLEEP: "SLEEP", PRESSURE: "PRESSURE", STATE: "STATE", HISTORY: "HISTORY"
    };

    /* Тонкие линейные иконки 24×24 (currentColor) для плиток и заголовков разделов. */
    var H2_TAB_IC = {
        DATA: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.4" r="3.1"/><path d="M4.8 21v-2.2c0-2.9 2.7-5 6-5h2.4c3.3 0 6 2.1 6 5V21"/><path d="M9.4 13.9c.7.6 1.6.9 2.6.9s1.9-.3 2.6-.9"/></svg>',
        NUTRITION: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7.6c-1.6-1.5-4-1.3-5.4.5-1.7 2.2-1.3 6.2.7 9 1.1 1.5 2.6 2.4 4.7 1.7 2.1.7 3.6-.2 4.7-1.7 2-2.8 2.4-6.8.7-9-1.4-1.8-3.8-2-5.4-.5z"/><path d="M12 7.6c0-2.2 1.4-3.7 3.9-4.3"/><path d="M13.4 5.9c.9-1.3 2.2-1.8 3.8-1.5-.7 1.4-2 2-3.8 1.5z"/></svg>',
        WATER: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2c3 3.7 6 6.8 6 10.6a6 6 0 0 1-12 0c0-3.8 3-6.9 6-10.6z"/><path d="M8.7 14.4c.2 1.8 1.3 3 3.1 3.3"/></svg>',
        STEPS: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><ellipse cx="7.8" cy="8" rx="2.9" ry="4.9" transform="rotate(-12 7.8 8)"/><path d="M5.4 15.1c1.7-.2 3.3 1 3.6 2.8.3 1.4-.8 2.5-2.3 2.3-1.6-.2-2.9-1.5-3-2.8-.1-1.2.6-2.1 1.7-2.3z"/><ellipse cx="16.6" cy="11.6" rx="2.9" ry="4.9" transform="rotate(12 16.6 11.6)"/><path d="M17.8 18c-1.7.1-2.8 1.4-2.6 2.7.2 1.4 1.8 2.4 3.4 2.1 1.6-.3 2.7-1.4 2.6-2.7-.2-1.3-1.8-2.3-3.4-2.1z"/></svg>',
        SLEEP: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/><path d="M17.4 3.6l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z"/></svg>',
        PRESSURE: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.2S4 15 4 9.5A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.5c0 5.5-8 10.7-8 10.7z"/><path d="M7 11.5h2.2l1.2-2.2 1.8 4 1.2-1.8H17"/></svg>',
        STATE: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><path d="M11.6 5.4C10 4.3 7.8 5 7.4 7.2c-1.9.4-2.8 2.7-1.4 4.2-1.3 1.7-.2 4 2 4.2.2 1.9 2.3 3 4 2.1l1.2-.9"/><path d="M12.4 5.4c1.6-1.1 3.8-.4 4.2 1.8 1.9.4 2.8 2.7 1.4 4.2 1.3 1.7.2 4-2 4.2-.2 1.9-2.3 3-4 2.1l-1.2-.9"/><path d="M12 5.2v14.2"/><path d="M9 10.2c.8-.6 1.6-.4 2 .2"/><path d="M15 12.8c-.6.7-1.4.8-2 .5"/></svg>',
        HISTORY: '<svg class="h2n-ni" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.6 12a8.4 8.4 0 1 0 2.5-6"/><path d="M3.4 4.2v4.2h4.2"/><path d="M12 7.6V12l3 1.8"/></svg>'
    };

    var H2_TABS = [
        { id: "DATA", name: "Данные", line: "Вес · ИМТ", desc: "Профиль тела и динамика веса: замеры, цель и ИМТ.", icon: H2_TAB_IC.DATA },
        { id: "NUTRITION", name: "Питание", line: "Калории · еда", desc: "Калории, норма и дневник приёмов пищи.", icon: H2_TAB_IC.NUTRITION },
        { id: "WATER", name: "Водный баланс", line: "Стаканы · мл", desc: "Сколько воды выпито сегодня и за последние 7 дней.", icon: H2_TAB_IC.WATER },
        { id: "STEPS", name: "Шаги и статистика", line: "Шаги · цель", desc: "Дневная активность: прогресс к цели, дистанция и энергия.", icon: H2_TAB_IC.STEPS },
        { id: "SLEEP", name: "Сон и будильник", line: "Сон · трекер", desc: "Запись ночи, качество сна, умный будильник и трекер.", icon: H2_TAB_IC.SLEEP },
        { id: "PRESSURE", name: "Давление", line: "120/80 · пульс", desc: "Дневник давления и пульса; пульс по камере — ниже.", icon: H2_TAB_IC.PRESSURE },
        { id: "STATE", name: "Состояние", line: "Опросник · разбор", desc: "Разбор симптомов и дневник настроения. Не диагноз.", icon: H2_TAB_IC.STATE },
        { id: "HISTORY", name: "История", line: "Журнал записей", desc: "Все разборы, осмотры и записи о самочувствии.", icon: H2_TAB_IC.HISTORY }
    ];

    function h2TabNormalize(v) {
        var t = String(v == null ? "" : v).toUpperCase();
        if (Object.prototype.hasOwnProperty.call(H2_TAB, t) && typeof H2_TAB[t] === "string") return t;
        return "";
    }

    function h2TabDef(tab) {
        var t = h2TabNormalize(tab) || H2_TAB.DATA, i;
        for (i = 0; i < H2_TABS.length; i++) if (H2_TABS[i].id === t) return H2_TABS[i];
        return H2_TABS[0];
    }

    function h2TabIndex(tab) {
        var t = h2TabNormalize(tab) || H2_TAB.DATA, i;
        for (i = 0; i < H2_TABS.length; i++) if (H2_TABS[i].id === t) return i;
        return 0;
    }

    function h2GroupNum(n) {
        var s = String(Math.round(Math.abs(num(n, 0))));
        var neg = num(n, 0) < 0 ? "−" : "";
        return neg + s.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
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
        /* Единый активный раздел: тот же приоритет (subtab → uiTab →
           UI.subtab), что у живых слотов h2GetSubtab. В старом сохранённом
           состоянии uiTab и subtab могли разойтись — тогда плитка и
           содержимое показывали разные разделы. */
        var t = "";
        try { t = h2TabNormalize(h2GetSubtab()); } catch (e) {}
        if (t) {
            UI.htab = t;
            return t;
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
            mod.health2.subtab = t;
            UI.subtab = t;
            try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        }
        return t;
    }

    function h2TileHtml(def, cur) {
        var on = def.id === cur;
        return '<button type="button" class="h2n-nav-tile' + (on ? " on" : "") + '" data-act="htab" data-tab="' +
            esc(def.id) + '" role="tab" aria-selected="' + (on ? "true" : "false") + '" title="' + esc(def.name) + '">' +
            '<span class="h2n-nav-ic">' + def.icon + '</span>' +
            '<span class="h2n-nav-n">' + esc(def.name) + '</span></button>';
    }

    function h2TabsHtml() {
        var cur = h2GetUiTab(), h = [], i;
        h.push('<div class="h2-card h2-hub h2n-hub">');
        h.push('<div class="h2n-hero">');
        h.push('<div class="h2n-hero-art">' + h2FigureSvg() + '</div>');
        h.push('<div class="h2n-hero-txt">');
        h.push('<div class="h2n-hero-k"><i class="h2n-hero-dot"></i>Карта здоровья</div>');
        h.push('<div class="h2n-hero-title">Организм<em>в деталях</em></div>');
        h.push('<div class="h2n-hero-sub">Восемь разделов о теле, питании, воде, движении, сне и самочувствии.</div>');
        h.push('<div class="h2n-hero-priv"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg><span>Данные хранятся только на устройстве и никуда не отправляются.</span></div>');
        h.push('</div></div>');
        h.push('<div class="h2n-nav" role="tablist" aria-label="Разделы здоровья">');
        for (i = 0; i < H2_TABS.length; i++) h.push(h2TileHtml(H2_TABS[i], cur));
        h.push('</div>');
        h.push('</div>');
        return h.join("");
    }

    function h2SectionHead(tab) {
        var def = h2TabDef(tab), idx = h2TabIndex(def.id);
        return '<div class="h2n-sechead">' +
            '<span class="h2n-sechead-ic">' + def.icon + '</span>' +
            '<div class="h2n-sechead-tx">' +
            '<div class="h2n-sechead-k">' + esc(def.line.toUpperCase()) + ' <i>·</i> ' + (idx < 9 ? "0" : "") + (idx + 1) + ' / 08</div>' +
            '<div class="h2n-sechead-t" role="heading" aria-level="2">' + esc(def.name) + '</div>' +
            '<div class="h2n-sechead-d">' + esc(def.desc) + '</div>' +
            '</div></div>';
    }

    /* Инфографическая фигура человека: контур из тонких линий и золотые внутренние зоны. */
    function h2FigureSvg() {
        var body = "M100 9C112 9 120 19 120 33C120 44 115 52 109 57C110 61 112 64 115 66C124 68 134 70 142 76C150 80 155 88 158 98C162 112 163 124 165 140C167 156 168 166 166 174C164 181 158 185 152 184C145 183 142 176 142 168C142 158 138 140 134 122C132 134 131 146 131 156C133 162 138 170 139 182C140 196 138 214 135 230C131 246 128 256 127 266C127 273 130 279 128 284C126 288 118 288 114 284C111 280 111 274 111 268C111 256 110 246 108 232C106 218 103 202 101 190L100 182L99 190C97 202 94 218 92 232C90 246 89 256 89 268C89 274 89 280 86 284C82 288 74 288 72 284C70 279 73 273 73 266C72 256 69 246 65 230C62 214 60 196 61 182C62 170 67 162 69 156C69 146 68 134 66 122C62 140 58 158 58 168C58 176 55 183 48 184C42 185 36 181 34 174C32 166 33 156 35 140C37 124 38 112 42 98C45 88 50 80 58 76C66 70 76 68 85 66C88 64 90 61 91 57C85 52 80 44 80 33C80 19 88 9 100 9Z";
        var scan = "", k = 0, y, major;
        for (y = 10; y < 290; y += 3.6) {
            k++;
            major = (k % 5 === 0);
            scan += '<line x1="20" y1="' + y.toFixed(1) + '" x2="180" y2="' + y.toFixed(1) + '" stroke="' + (major ? "#dbd7dd" : "#dbd7dd") + '" stroke-width="' + (major ? "0.8" : "0.45") + '" opacity="' + (major ? "0.34" : "0.2") + '"/>';
        }
        var ticks = "", a, rad, r1, r2, ax, ay, bx, by;
        for (a = 0; a < 360; a += 6) {
            rad = a * Math.PI / 180;
            r1 = 89; r2 = (a % 30 === 0) ? 95 : 92;
            ax = 100 + r1 * Math.cos(rad); ay = 150 + r1 * Math.sin(rad);
            bx = 100 + r2 * Math.cos(rad); by = 150 + r2 * Math.sin(rad);
            ticks += '<line x1="' + ax.toFixed(1) + '" y1="' + ay.toFixed(1) + '" x2="' + bx.toFixed(1) + '" y2="' + by.toFixed(1) + '"/>';
        }
        var lungL = 'M98 76 C92 73 83 77 80 86 C77 96 79 108 86 114 C92 118 97 114 97 107 C97 100 96 93 97 87 C97 82 99 80 98 76 Z';
        var s = [];
        s.push('<svg class="h2n-fig" viewBox="0 0 200 300" role="img" aria-label="Схема тела человека: золотым подсвечены мозг, сердце, лёгкие, желудок и кишечник; рядом капли воды и месяц — сон">');
        s.push('<defs>');
        s.push('<linearGradient id="h2nFigGold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbd7dd"/><stop offset="0.45" stop-color="#dbd7dd"/><stop offset="1" stop-color="#35332d"/></linearGradient>');
        s.push('<linearGradient id="h2nFigBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e0d7c8"/><stop offset="0.55" stop-color="#f1ebe0"/><stop offset="1" stop-color="#f1ebe0"/></linearGradient>');
        s.push('<linearGradient id="h2nFigOrgan" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dbd7dd"/><stop offset="0.55" stop-color="#dbd7dd"/><stop offset="1" stop-color="#35332d"/></linearGradient>');
        s.push('<radialGradient id="h2nFigHalo" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#dbd7dd" stop-opacity="0.2"/><stop offset="0.6" stop-color="#dbd7dd" stop-opacity="0.06"/><stop offset="1" stop-color="#dbd7dd" stop-opacity="0"/></radialGradient>');
        s.push('<linearGradient id="h2nFigSweep" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#dbd7dd" stop-opacity="0"/><stop offset="0.5" stop-color="#dbd7dd" stop-opacity="0.17"/><stop offset="1" stop-color="#dbd7dd" stop-opacity="0"/></linearGradient>');
        s.push('<filter id="h2nFigGlow" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="2.1" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>');
        s.push('<filter id="h2nFigSoft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="0.8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>');
        s.push('<clipPath id="h2nFigClip"><path d="' + body + '"/></clipPath>');
        s.push('<mask id="h2nFigMoonMask" maskUnits="userSpaceOnUse" x="158" y="16" width="36" height="36"><rect x="158" y="16" width="36" height="36" fill="#1c1a16"/><circle cx="183" cy="27" r="9" fill="#f8f4eb"/></mask>');
        s.push('</defs>');
        /* фон-инфографика: ореол, шкала, засечки, линия земли */
        s.push('<g aria-hidden="true">');
        s.push('<circle cx="100" cy="150" r="86" fill="url(#h2nFigHalo)"/>');
        s.push('<circle cx="100" cy="150" r="86" fill="none" stroke="#dbd7dd" stroke-opacity="0.22" stroke-width="0.6"/>');
        s.push('<circle cx="100" cy="150" r="74" fill="none" stroke="#dbd7dd" stroke-opacity="0.1" stroke-width="0.6" stroke-dasharray="1 4"/>');
        s.push('<path d="M100 57 A93 93 0 0 1 193 150" fill="none" stroke="#dbd7dd" stroke-opacity="0.32" stroke-width="0.8"/>');
        s.push('<path d="M7 150 A93 93 0 0 1 42 80" fill="none" stroke="#dbd7dd" stroke-opacity="0.18" stroke-width="0.8"/>');
        s.push('<g stroke="#dbd7dd" stroke-opacity="0.34" stroke-width="0.7" stroke-linecap="round">' + ticks + '</g>');
        s.push('<ellipse cx="100" cy="291" rx="44" ry="3.5" fill="#f8f4eb" opacity="0.5"/>');
        s.push('<line x1="52" y1="295" x2="148" y2="295" stroke="#dbd7dd" stroke-opacity="0.28" stroke-width="0.6"/>');
        s.push('</g>');
        /* силуэт: тёмная заливка, тонкие горизонтальные "просветы" и бегущий блик */
        s.push('<g clip-path="url(#h2nFigClip)">');
        s.push('<path d="' + body + '" fill="url(#h2nFigBody)"/>');
        s.push('<g class="h2n-fig-scan">' + scan + '</g>');
        s.push('<rect class="h2n-fig-sweep" x="20" y="0" width="160" height="26" fill="url(#h2nFigSweep)"/>');
        s.push('</g>');
        /* контур */
        s.push('<path d="' + body + '" fill="none" stroke="#dbd7dd" stroke-opacity="0.28" stroke-width="3.2" filter="url(#h2nFigGlow)" class="h2n-fig-glow"/>');
        s.push('<path d="' + body + '" fill="none" stroke="url(#h2nFigGold)" stroke-width="1.05" stroke-linejoin="round" class="h2n-fig-outline"/>');
        /* внутренние органы */
        s.push('<g clip-path="url(#h2nFigClip)">');
        s.push('<g class="h2n-fig-lungs" filter="url(#h2nFigSoft)"><path d="' + lungL + '" fill="#dbd7dd" fill-opacity="0.12" stroke="#dbd7dd" stroke-width="0.85"/><path d="' + lungL + '" transform="translate(200 0) scale(-1 1)" fill="#dbd7dd" fill-opacity="0.12" stroke="#dbd7dd" stroke-width="0.85"/></g>');
        s.push('<g fill="none" stroke="#dbd7dd" stroke-width="0.8" stroke-linecap="round" stroke-opacity="0.7"><path d="M100 61 V75"/><path d="M100 75 C96 80 93 84 91 88"/><path d="M100 75 C104 80 107 84 109 88"/></g>');
        s.push('<path d="M106 122 C100 120 94 122 91 128 C87 134 85 141 90 145 C95 149 104 145 107 140 C109 137 111 134 113 132 L109 128 C105 131 101 131 99 128 C98 125 101 123 106 122 Z" fill="#dbd7dd" fill-opacity="0.18" stroke="#dbd7dd" stroke-width="0.8" filter="url(#h2nFigSoft)"/>');
        s.push('<g fill="none" stroke="#dbd7dd" stroke-width="0.85" stroke-linecap="round" stroke-linejoin="round"><path d="M86 150 C90 147 95 150 100 150 C105 150 110 147 114 150 L114 167 C114 172 111 175 106 175 L94 175 C89 175 86 172 86 167 Z" fill="#dbd7dd" fill-opacity="0.06"/><path d="M96 155 C101 152 108 154 106 159 C104 164 94 160 93 164 C92 169 104 168 109 164"/><path d="M110 155 C112 158 112 162 111 166"/></g>');
        s.push('<polyline class="h2n-fig-ecg" points="66,119.5 84,119.5 88,119.5 90,115 94,126 98,111 102,119.5 106,119.5 120,119.5 134,119.5" fill="none" stroke="#dbd7dd" stroke-width="0.85" stroke-linejoin="round" stroke-linecap="round" filter="url(#h2nFigGlow)"/>');
        s.push('<g class="h2n-fig-heart" filter="url(#h2nFigGlow)"><path d="M104 104 C100 98 92 94 92 87 C92 81 99 79 104 84 C109 79 116 81 116 87 C116 94 108 98 104 104 Z" fill="url(#h2nFigOrgan)" stroke="#dbd7dd" stroke-width="0.7"/><path d="M98.5 87 C98.5 90 100 92 102 93.7" fill="none" stroke="#35332d" stroke-opacity="0.45" stroke-width="0.7" stroke-linecap="round"/></g>');
        s.push('<g class="h2n-fig-brain" filter="url(#h2nFigGlow)"><path d="M100 16 C95 11 87 13 86 19 C81 21 80 28 84 31 C84 37 90 40 96 38 L100 34 Z" fill="url(#h2nFigOrgan)" fill-opacity="0.92" stroke="#dbd7dd" stroke-width="0.5"/><path d="M100 16 C105 11 113 13 114 19 C119 21 120 28 116 31 C116 37 110 40 104 38 L100 34 Z" fill="url(#h2nFigOrgan)" fill-opacity="0.74" stroke="#dbd7dd" stroke-width="0.5"/><path d="M100 17 V34" fill="none" stroke="#35332d" stroke-width="0.6" opacity="0.6"/><g fill="#dbd7dd" stroke="none"><circle cx="91.5" cy="23" r="1.1"/><circle cx="108" cy="25" r="1.2"/><circle cx="93" cy="31" r="1.1"/><circle cx="107" cy="33" r="1"/><circle cx="100" cy="24" r="0.9"/></g></g>');
        s.push('<g fill="none" stroke="#35332d" stroke-width="0.7" stroke-linecap="round"><path d="M100 70 C93 71 86 75 82 82" opacity="0.28"/><path d="M100 70 C107 71 114 75 118 82" opacity="0.28"/></g>');
        s.push('</g>');
        /* вода и сон — деликатные бирюзово-золотые акценты вокруг фигуры */
        s.push('<g fill="#35332d" filter="url(#h2nFigSoft)"><g transform="translate(182 121) scale(0.85)"><path class="h2n-drop h2n-drop1" d="M0 -7 C-1.8 -3.8 -4.5 0 -4.5 3 A4.5 4.5 0 0 0 4.5 3 C4.5 0 1.8 -3.8 0 -7 Z"/></g><g transform="translate(188 148) scale(0.6)"><path class="h2n-drop h2n-drop2" d="M0 -7 C-1.8 -3.8 -4.5 0 -4.5 3 A4.5 4.5 0 0 0 4.5 3 C4.5 0 1.8 -3.8 0 -7 Z"/></g><g transform="translate(177 173) scale(0.95)"><path class="h2n-drop h2n-drop3" d="M0 -7 C-1.8 -3.8 -4.5 0 -4.5 3 A4.5 4.5 0 0 0 4.5 3 C4.5 0 1.8 -3.8 0 -7 Z"/></g></g>');
        s.push('<g aria-hidden="true"><circle cx="174" cy="32" r="10.5" fill="#dbd7dd" mask="url(#h2nFigMoonMask)" filter="url(#h2nFigSoft)"/><path class="h2n-star h2n-star1" d="M155 22 l1 2.8 2.8 1 -2.8 1 -1 2.8 -1 -2.8 -2.8 -1 2.8 -1 z" fill="#dbd7dd"/><circle class="h2n-star h2n-star2" cx="159" cy="42" r="0.9" fill="#dbd7dd" opacity="0.6"/><circle cx="189" cy="48" r="1.1" fill="#dbd7dd" opacity="0.75"/></g>');
        s.push('</svg>');
        return s.join("");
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
            temp: KB_UI.temp === "" ? null : numOrNull(KB_UI.temp),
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
        if (o.temp != null && o.temp !== "") { var tn = numOrNull(o.temp); if (tn !== null && tn >= 30 && tn <= 45) t = tn; }
        return {
            ids: ids,
            has: function (sid) { return ids.indexOf(sid) >= 0; },
            levels: lvl,
            durations: dur,
            temp: t,
            memo: txt(o.memo, MAX_MEMO),
            duration: o.duration ? String(o.duration) : "",
            age: o.age != null ? numOrNull(o.age) : null,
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
        if (inp.age == null && prof.age != null) inp.age = numOrNull(prof.age);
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
            '.h2-privacy{font-size:9px;color:var(--ash-dim,#6b6357);line-height:1.4;margin-top:6px}',
            '.h2-micro{font-size:9px;letter-spacing:.06em;color:var(--ash)}',
            '.h2-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}',
            '.h2-grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}',
            '.h2-btn{flex:1;min-height:38px;padding:8px 10px;border-radius:8px;border:1px solid var(--line-bright,#e0d7c8);background:transparent;color:var(--text);font-family:inherit;font-size:10px;letter-spacing:.08em;text-transform:uppercase;cursor:pointer}',
            '.h2-btn:hover{border-color:var(--amber)}',
            '.h2-btn[disabled]{opacity:.45}',
            '.h2-btn-main{border-color:var(--amber);background:rgba(42,38,32,.12);color:var(--amber-bright,#dbd7dd)}',
            '.h2-btn-ghost{color:var(--ash)}',
            '.h2-btn-dangerline{border-color:#35332d;color:var(--ink)}',
            '.h2-fld{display:flex;flex-direction:column;gap:4px;font-size:9px;letter-spacing:.08em;color:var(--ash);margin-top:8px}',
            '.h2-input{width:100%;box-sizing:border-box;padding:8px 9px;border-radius:8px;border:1px solid var(--line);background:var(--bg-panel-2,#f1ebe0);color:var(--text);font-family:inherit;font-size:11px}',
            '.h2-input:focus{outline:none;border-color:var(--amber)}',
            'textarea.h2-input{min-height:64px;resize:vertical}',
            '.h2-empty{padding:12px 8px;font-size:10px;color:var(--ash);text-align:center;line-height:1.5}',
            '.h2-groups,.h2-kb-groups,.h2-kb-chips,.h2-kb-syms{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '.h2-grp,.h2-chip-k{padding:5px 7px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--ash);font-family:inherit;font-size:9px;cursor:pointer}',
            '.h2-grp.on,.h2-chip-k.on{border-color:var(--amber);color:var(--amber)}',
            '.h2-kb-groups{padding-bottom:2px}',
            '.h2-sympick,.h2-kb-syms{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;max-height:260px;overflow:auto}',
            '.h2-sym,.h2-sym2{padding:6px 8px;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--text);font-family:inherit;font-size:10px;cursor:pointer;line-height:1.3;text-align:left}',
            '.h2-sym.on,.h2-sym2.on{border-color:var(--amber);color:var(--amber-bright,#dbd7dd);background:rgba(42,38,32,.1)}',
            '.h2-sym.red,.h2-sym2.red{border-color:#e0d7c8}',
            '.h2-sym.mind,.h2-sym2.mind{color:#35332d}',
            '.h2-sym.mind.on,.h2-sym2.mind.on{color:#654a6c}',
            '.h2-kb-picked{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '.h2-picked{display:inline-flex;align-items:center;gap:4px;padding:4px 7px;border:1px solid var(--amber-dim,#35332d);border-radius:6px;font-size:10px;color:var(--amber-bright,#dbd7dd);background:transparent;font-family:inherit;cursor:pointer}',
            '.h2-kb-run{width:100%;margin-top:12px;min-height:46px;font-size:12px;letter-spacing:.12em}',
            '.h2-kb-runhint{font-size:9px;color:var(--ash);text-align:center;margin-top:6px}',
            '.h2-kbhead .h2-title{font-size:13px}',
            '.h2-kbstate{margin-top:8px;padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--bg-panel-2,#f1ebe0);font-size:11px;line-height:1.5}',
            '.h2-step-head{display:flex;align-items:center;gap:8px;margin-bottom:8px}',
            '.h2-step-n{width:22px;height:22px;display:inline-flex;align-items:center;justify-content:center;border:1px solid var(--amber-dim,#35332d);border-radius:50%;font-size:9px;color:var(--amber)}',
            '.h2-step-t{font-size:11px;letter-spacing:.1em;color:var(--amber)}',
            '.h2-step-s{font-size:9px;color:var(--ash)}',
            '.h2-kbsum{margin-top:8px;padding:8px 10px;border-left:2px solid var(--amber);font-size:11px;line-height:1.5;color:var(--text)}',
            '.h2-kb-pair{display:grid;grid-template-columns:1fr;gap:8px;margin-top:8px}',
            '.h2-kbcard{border:1px solid var(--line-bright,#e0d7c8);border-radius:10px;padding:10px;background:rgba(42,38,32,.04)}',
            '.h2-kbcard.urgent{border-color:#35332d;background:rgba(42,38,32,.08)}',
            '.h2-kbcard.mental{border-color:#35332d;background:rgba(42,38,32,.08)}',
            '.h2-kbcard-sys{font-size:9px;letter-spacing:.14em;color:var(--ash)}',
            '.h2-kbcard-name{font-size:13px;line-height:1.35;color:var(--amber-bright,#dbd7dd);margin-top:4px}',
            '.h2-kbcard.mental .h2-kbcard-name{color:#654a6c}',
            '.h2-kbconf{margin-top:6px;font-size:10px;display:flex;gap:8px;align-items:baseline}',
            '.h2-kbconf .w{letter-spacing:.06em}',
            '.h2-kbconf .p{color:var(--ash);font-size:9px}',
            '.h2-bars{display:inline-flex;gap:2px;margin-left:5px}',
            '.h2-bars i{display:inline-block;width:3px;height:8px;background:var(--line-bright,#e0d7c8)}',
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
            '.h2-sos{border:2px solid #35332d;border-radius:10px;padding:12px;margin-top:8px;background:rgba(42,38,32,.12)}',
            '.h2-sos-t{font-size:12px;letter-spacing:.06em;color:var(--ink);line-height:1.4}',
            '.h2-sos-w{font-size:11px;line-height:1.5;margin-top:6px;color:var(--text)}',
            '.h2-sos-num{font-size:26px;letter-spacing:.1em;margin-top:8px;color:var(--amber-bright,#dbd7dd)}',
            '.h2-sos-ph{margin-top:8px;display:flex;flex-direction:column;gap:4px;font-size:10px}',
            '.h2-sos-row{display:flex;justify-content:space-between;gap:8px;padding:5px 6px;border:1px solid rgba(42,38,32,.4);border-radius:6px}',
            '.h2-sos-row b{color:var(--amber-bright,#dbd7dd)}',
            '.h2-kburgen{border:1px solid #35332d;border-radius:10px;padding:10px;background:rgba(42,38,32,.1);margin-top:8px}',
            '.h2-kburgen-t{font-size:11px;letter-spacing:.1em;color:var(--ink)}',
            '.h2-kburgen .w{font-size:10px;line-height:1.5;margin-top:4px}',
            '.h2-kbcheck{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-bottom:1px dashed var(--line);cursor:pointer}',
            '.h2-kbcheck:last-child{border-bottom:none}',
            '.h2-kbcheck input{margin-top:2px;accent-color:var(--ink)}',
            '.h2-kbcheck .n{font-size:10px;color:var(--ash);min-width:14px}',
            '.h2-kbcheck .t{font-size:11px;line-height:1.45}',
            '.h2-kbcheck.on .t{color:var(--ash);text-decoration:line-through}',
            '.h2-kbrep{margin-top:8px;display:flex;flex-direction:column;gap:4px}',
            '.h2-kbrep-row{display:flex;justify-content:space-between;gap:8px;font-size:10px;padding:4px 0;border-bottom:1px dashed var(--line)}',
            '.h2-kbrep-row .n{color:var(--text)}',
            '.h2-kbrep-row .c{color:var(--amber)}',
            '.h2-kbrep-row .r{color:var(--ink)}',
            '.h2-entry{position:relative;border:1px solid var(--line);border-radius:8px;padding:8px 9px;margin-top:8px}',
            '.h2-entry-top{display:flex;justify-content:space-between;font-size:9px;color:var(--ash)}',
            '.h2-entry-items{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}',
            '.h2-entry-temp{color:var(--amber)}',
            '.h2-tag{display:inline-flex;align-items:center;gap:3px;padding:3px 6px;border:1px solid var(--line-bright,#e0d7c8);border-radius:5px;font-size:9px}',
            '.h2-tag.danger{border-color:#35332d;color:var(--ink)}',
            '.h2-memo{margin-top:6px;font-size:10px;line-height:1.45;color:var(--ash);white-space:pre-wrap;word-break:break-word}',
            '.h2-del{position:absolute;top:6px;right:6px;border:none;background:transparent;color:var(--ash);font-size:11px;cursor:pointer}',
            '.h2-selected{margin-top:10px;border-top:1px dashed var(--line);padding-top:8px}',
            '.h2-pickrow{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:10px}',
            '.h2-pickrow .nm{flex:1}',
            '.h2-pickrow .h2-input{width:auto;min-width:52px;padding:5px 6px;font-size:10px}',
            '.h2-pickrow .rm{border:none;background:transparent;color:#35332d;font-size:12px;cursor:pointer}',
            '.h2-flag{border:2px solid #35332d;border-radius:10px;padding:10px;margin:0 0 10px;background:rgba(42,38,32,.12);font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2-flag.soft{border-width:1px;background:rgba(42,38,32,.07)}',
            '.h2-flag .t{font-size:11px;letter-spacing:.1em;color:var(--ink)}',
            '.h2-flag .w{font-size:10px;line-height:1.5;margin-top:4px}',
            '.h2-flag .sos{font-size:22px;letter-spacing:.1em;color:var(--amber-bright,#dbd7dd);margin-top:6px}',
            '.h2-flag .tel{font-size:10px;color:var(--text)}',
            '.h2-find{border:1px solid var(--line);border-radius:8px;padding:8px 9px;margin-top:8px}',
            '.h2-find-h{display:flex;justify-content:space-between;gap:8px;align-items:baseline}',
            '.h2-find-t{font-size:12px;color:var(--amber-bright,#dbd7dd)}',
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
            '.h2-emerg{position:fixed;inset:0;z-index:90;background:rgba(248,244,235,.97);display:flex;flex-direction:column;justify-content:center;padding:24px;text-align:center;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2-emerg-t{font-size:12px;letter-spacing:.14em;color:var(--ink)}',
            '.h2-emerg-n{font-size:56px;letter-spacing:.08em;color:var(--amber-bright,#dbd7dd);margin:10px 0}',
            '.h2-emerg-w{font-size:11px;line-height:1.5;color:var(--text)}',
            '.h2-emerg-ph{margin:12px 0;display:flex;flex-direction:column;gap:6px;font-size:11px}',
            '.h2-emerg-ph div{display:flex;justify-content:space-between;gap:10px;border:1px solid var(--line-bright,#e0d7c8);border-radius:6px;padding:6px 8px}',
            '.h2-legacy{margin-top:14px;padding-top:10px;border-top:1px solid var(--line)}',
            '@media (min-width:480px){.h2-kb-pair{grid-template-columns:1fr 1fr}}',
            '.h2-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}',
            '@media (min-width:480px){.h2-tabs{grid-template-columns:repeat(4,minmax(0,1fr))}}',
            '.h2-tab{display:flex;flex-direction:column;align-items:flex-start;gap:6px;padding:10px 9px;border:1px solid var(--line);border-radius:10px;background:var(--bg-panel);color:var(--ash);font-family:inherit;cursor:pointer;text-align:left;transition:border-color .18s ease,background .18s ease,color .18s ease,transform .18s ease}',
            '.h2-tab:hover{border-color:var(--amber-dim,#35332d);color:var(--text)}',
            '.h2-tab.on{border-color:var(--amber);color:var(--amber-bright,#dbd7dd);background:rgba(42,38,32,.08)}',
            '.h2-tab svg{display:block}',
            '.h2-tab-n{font-size:8px;letter-spacing:.14em;color:var(--ash-dim,#6b6357)}',
            '.h2-tab-l{font-size:10px;letter-spacing:.1em;line-height:1.25;text-transform:uppercase}',
            '.h2-tab-d{font-size:8px;line-height:1.4;color:var(--ash)}',
            '.h2-tab.on .h2-tab-n{color:var(--amber-dim,#35332d)}',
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
            '.h2-kbg-h{font-size:10px;letter-spacing:.12em;color:var(--amber-dim,#35332d);margin-bottom:6px}',
            '.h2-kbg-h.mind{color:#35332d}',
            '.h2-kbg-card{border:1px solid var(--line);border-radius:9px;padding:9px;background:var(--bg-panel)}',
            '.h2-kbg-card.urg{border-color:#e0d7c8}',
            '.h2-kbg-card.top{border-color:var(--line-bright,#e0d7c8);background:rgba(42,38,32,.05)}',
            '.h2-kbg-t{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:11px;line-height:1.35;color:var(--text)}',
            '.h2-kbg-t b{color:var(--amber-bright,#dbd7dd);font-weight:600}',
            '.h2-kbg-w{font-size:9px;letter-spacing:.06em;color:var(--amber-dim,#35332d);white-space:nowrap}',
            '.h2-kbg-w.hi{color:var(--amber-bright,#dbd7dd)}',
            '.h2-kbg-l{font-size:9px;line-height:1.55;margin-top:5px;color:var(--ash)}',
            '.h2-kbg-l b{color:var(--text);font-weight:600}',
            '.h2-kbg-now{border-left:2px solid var(--amber);padding-left:7px;color:var(--text)}',
            '.h2-kbg-empty{font-size:9px;line-height:1.5;color:var(--ash);padding:8px 0}',
            '.h2-hero{padding-bottom:10px}',
            '.h2-sum{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:10px}',
            '.h2-sum-c{border:1px solid var(--line);border-radius:9px;padding:9px 4px 8px;background:var(--bg-panel-2,#f1ebe0);text-align:center;min-width:0}',
            '.h2-sum-c .v{font-size:16px;line-height:1.15;color:var(--amber-bright,#dbd7dd);white-space:nowrap}',
            '.h2-sum-c .v .u{font-size:9px;color:var(--ash);margin-left:2px}',
            '.h2-sum-c .k{font-size:8px;letter-spacing:.1em;color:var(--ash);margin-top:5px}',
            '.h2-sum-c .s{font-size:8px;line-height:1.3;color:var(--ash-dim,#6b6357);margin-top:2px}',
            '.h2-sumfoot{display:flex;align-items:center;gap:10px;margin-top:10px}',
            '.h2-sumfoot .h2-btn{flex:0 0 auto;min-height:34px;padding:7px 14px;font-size:9px;letter-spacing:.1em}',
            '.h2-sumfoot .h2-micro{flex:1;line-height:1.4}',
            '.h2-sec{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px}',
            '.h2-mini{position:relative;border:1px solid var(--line);border-radius:9px;padding:8px 7px 7px;background:var(--bg-panel-2,#f1ebe0);min-width:0}',
            '.h2-mini-tap{cursor:pointer}',
            '.h2-mini-tap:hover{border-color:var(--amber-dim,#35332d)}',
            '.h2-mini .v{font-size:14px;line-height:1.2;color:var(--amber-bright,#dbd7dd);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-mini .v .u{font-size:8px;color:var(--ash);margin-left:2px}',
            '.h2-mini .k{font-size:8px;letter-spacing:.1em;color:var(--ash);margin-top:4px}',
            '.h2-mini .s{font-size:8px;line-height:1.35;color:var(--ash-dim,#6b6357);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-mini-go{color:var(--amber-dim,#35332d)!important;margin-top:5px!important}',
            '.h2-mini-act{display:flex;gap:4px;margin-top:6px}',
            '.h2-mini-btn{flex:1;min-height:22px;padding:2px 4px;border:1px solid var(--line);border-radius:5px;background:transparent;color:var(--amber);font-family:inherit;font-size:10px;line-height:1;cursor:pointer}',
            '.h2-mini-btn[disabled]{opacity:.4}',
            '.h2-mini-btn:active{transform:scale(.96)}',
            '.h2-mini-inp{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:6px;background:transparent;color:var(--amber-bright,#dbd7dd);font-family:inherit;font-size:13px;padding:3px 4px;min-width:0}',
            '.h2-mini-inp:focus{outline:none;border-color:var(--amber)}',
            '.h2-sheet{position:fixed;left:0;right:0;top:0;bottom:66px;z-index:260;display:flex;align-items:flex-end;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2-sheet-bg{position:absolute;inset:0;background:rgba(248,244,235,.72)}',
            '.h2-sheet-card{position:relative;width:100%;max-height:80vh;overflow:auto;padding:8px 14px 22px;border-top:1px solid var(--amber-dim,#35332d);border-radius:16px 16px 0 0;background:var(--bg-panel,#f1ebe0);box-shadow:0 -18px 40px rgba(248,244,235,.55);animation:h2SheetUp .22s ease-out}',
            '.h2-sheet-grab{width:38px;height:4px;border-radius:2px;background:var(--line-bright,#e0d7c8);margin:2px auto 12px}',
            '.h2-sheet-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:0 0 10px}',
            '.h2-sheet-title{font-size:12px;letter-spacing:.12em;color:var(--amber)}',
            '.h2-sheet-sub{font-size:9px;letter-spacing:.08em;color:var(--ash);text-align:right}',
            '@keyframes h2SheetUp{from{transform:translateY(24px);opacity:.6}to{transform:none;opacity:1}}',
            '@media (min-width:520px){.h2-sheet{align-items:center;justify-content:center;padding:18px}.h2-sheet-card{max-width:430px;border:1px solid var(--line-bright,#e0d7c8);border-radius:14px;padding:12px 14px 18px}}',
            '@media (prefers-reduced-motion:reduce){.h2-sheet-card{animation:none}}',
            '.h2-hstats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px}',
            '.h2-hd-num{border:1px solid var(--line);border-radius:8px;padding:7px 6px;background:var(--bg-panel-2,#f1ebe0);text-align:center}',
            '.h2-hd-num .v{font-size:14px;color:var(--amber-bright,#dbd7dd);line-height:1.2}',
            '.h2-hd-num .k{font-size:8px;letter-spacing:.1em;color:var(--ash);margin-top:3px}',
            '.h2-hd-num .s{font-size:8px;color:var(--ash-dim,#6b6357);margin-top:2px;line-height:1.3}',
            '.h2-water{height:10px;border-radius:6px;border:1px solid var(--line);background:var(--bg-panel-2,#f1ebe0);overflow:hidden;margin-top:8px}',
            '.h2-water-fill{height:100%;background:linear-gradient(90deg,var(--amber-dim,#35332d),var(--amber));transition:width .35s ease;animation:h2Fill .6s ease-out}',
            '@keyframes h2Fill{from{opacity:.35}to{opacity:1}}',
            '.h2-grid3{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:8px}',
            '.h2-hchart{width:100%;height:76px;display:block;margin-top:8px;color:var(--amber-dim,#35332d)}',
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
            '.h2-sum-edit:hover{color:var(--amber-bright,#dbd7dd)}',
            '.h2-quickcard{padding:9px 11px 10px}',
            '.h2-quick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}',
            '.h2-qm{min-width:0;padding:12px 12px 11px;border:1px solid var(--line);border-radius:13px;background:linear-gradient(155deg,rgba(42,38,32,.055),transparent 62%),rgba(248,244,235,.16);text-align:left;font-family:inherit;color:var(--text)}',
            '.h2-qm:first-child{border-left:1px solid var(--line)}',
            '.h2-qm .k{display:flex;align-items:center;gap:6px;font-size:10px;color:var(--ash);letter-spacing:0;text-transform:none}',
            '.h2-qm .k svg{width:17px;height:17px;flex:0 0 auto;fill:none;stroke:var(--amber);stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round}',
            '.h2-qm .v{font-size:21px;line-height:1.15;color:var(--amber-bright,#dbd7dd);margin-top:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-qm .v .u{font-size:9px;color:var(--ash);margin-left:2px}',
            '.h2-qm .s{font-size:8px;line-height:1.3;color:var(--ash-dim,#6b6357);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2-qbar{height:4px;margin-top:9px;border-radius:999px;background:rgba(28,26,22,.07);overflow:hidden}',
            '.h2-qbar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,var(--amber-dim,#35332d),var(--amber,#dbd7dd));transition:width .25s ease}',
            '.h2-qm-tap{cursor:pointer}',
            '.h2-qm-tap:hover .v{color:var(--amber)}',
            '.h2-qm-act{display:flex;gap:4px;margin-top:5px}',
            '.h2-qbtn{width:24px;height:22px;border:1px solid var(--line);border-radius:5px;background:transparent;color:var(--amber);font-family:inherit;font-size:11px;line-height:1;cursor:pointer;padding:0}',
            '.h2-qbtn[disabled]{opacity:.35}',
            '.h2-qbtn:active{transform:scale(.94)}',
            '.h2-qinp{width:100%;box-sizing:border-box;border:0;border-bottom:1px dashed var(--line-bright,#e0d7c8);background:transparent;color:var(--amber-bright,#dbd7dd);font-family:inherit;font-size:15px;padding:0 0 2px;min-width:0}',
            '.h2-qinp:focus{outline:none;border-color:var(--amber)}',
            '.h2-dirow{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;text-align:left;font-family:inherit;cursor:pointer;transition:border-color .18s ease;border-radius:14px;padding:14px;background:linear-gradient(155deg,rgba(42,38,32,.055),transparent 62%),var(--bg-panel-2)}',
            '.h2-diary-main{display:flex;align-items:center;gap:9px;min-width:0}',
            '.h2-diary-main svg{width:19px;height:19px;flex:0 0 auto;fill:none;stroke:var(--amber);stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round}',
            '.h2-dirow:hover{border-color:var(--amber-dim,#35332d)}',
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
            '.h2q-tile{display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:12px 11px;border:1px solid var(--line);border-radius:12px;background:var(--bg-panel-2,#f1ebe0);color:var(--text);font-family:inherit;text-align:left;cursor:pointer;transition:border-color .18s ease,transform .18s ease,background .18s ease}',
            '.h2q-tile:hover{border-color:var(--amber-dim,#35332d);background:rgba(42,38,32,.05);transform:translateY(-1px)}',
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
            '.h2q-opt:hover{border-color:var(--amber);background:rgba(42,38,32,.06)}',
            '.h2q-opt:active{transform:scale(.995)}',
            '.h2q-opt .a{color:var(--amber);opacity:.65;font-size:11px}',
            '.h2q-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px}',
            '.h2q-back{border:none;background:transparent;color:var(--ash);font-family:inherit;font-size:9px;letter-spacing:.06em;cursor:pointer;padding:6px 0}',
            '.h2q-back[disabled]{opacity:.35}',
            '.h2q-urgent{border:1px solid #35332d;border-radius:12px;padding:12px;background:rgba(42,38,32,.1);margin-bottom:10px;animation:h2qIn .24s ease-out both}',
            '.h2q-urgent-t{font-size:12px;letter-spacing:.14em;color:var(--ink)}',
            '.h2q-flag{font-size:10px;line-height:1.5;color:var(--text);margin-top:6px}',
            '.h2q-urgent-row{display:flex;align-items:baseline;gap:8px;margin-top:8px;font-size:9px;color:var(--ash)}',
            '.h2q-urgent-row b{font-size:22px;line-height:1;color:var(--amber-bright,#dbd7dd);letter-spacing:.04em}',
            '.h2q-urgent .h2-btn{margin-top:9px}',
            '.h2q-dir{border:1px solid var(--line);border-radius:12px;padding:10px 11px;margin-top:8px;background:var(--bg-panel-2,#f1ebe0);animation:h2qIn .28s ease-out both}',
            '.h2q-dir-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}',
            '.h2q-dir-t{font-size:13px;line-height:1.3;color:var(--amber-bright,#dbd7dd)}',
            '.h2q-dir-spec{font-size:8px;line-height:1.3;color:var(--ash);text-align:right}',
            '.h2q-lbl{font-size:8px;letter-spacing:.12em;color:var(--amber-dim,#35332d);margin-top:8px}',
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
            '.h2q-searchrow{margin-top:12px}',
            '.h2q-search{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--bg-panel-2,#f1ebe0);color:var(--text);font-family:inherit;font-size:12px;outline:none;transition:border-color .18s ease}',
            '.h2q-search:focus{border-color:var(--amber)}',
            '.h2q-search::placeholder{color:var(--ash);opacity:.75}',
            '.h2q-sub{font-size:8px;letter-spacing:.12em;color:var(--amber-dim,#35332d);margin-top:12px}',
            '.h2q-cats{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}',
            '.h2q-cat{padding:5px 9px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--ash);font-family:inherit;font-size:9px;letter-spacing:.03em;cursor:pointer;transition:border-color .16s ease,background .16s ease,color .16s ease}',
            '.h2q-cat:hover{border-color:var(--amber-dim,#35332d);color:var(--text)}',
            '.h2q-cat.on{border-color:var(--amber);background:rgba(42,38,32,.12);color:var(--amber-bright,#dbd7dd)}',
            '.h2q-chips{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}',
            '.h2q-chip{padding:5px 9px;border:1px solid var(--line);border-radius:999px;background:transparent;color:var(--text);font-family:inherit;font-size:10px;line-height:1.3;cursor:pointer;transition:border-color .16s ease,background .16s ease}',
            '.h2q-chip.on{border-color:var(--amber);background:rgba(42,38,32,.1)}',
            '.h2q-chip.on.dng{border-color:#35332d;background:rgba(42,38,32,.12)}',
            '.h2q-syms{display:flex;flex-wrap:wrap;gap:5px;margin-top:6px}',
            '.h2q-sym{padding:6px 10px;border:1px solid var(--line);border-radius:9px;background:var(--bg-panel-2,#f1ebe0);color:var(--text);font-family:inherit;font-size:10px;line-height:1.3;text-align:left;cursor:pointer;transition:border-color .16s ease,background .16s ease,transform .16s ease}',
            '.h2q-sym:hover{border-color:var(--amber-dim,#35332d);transform:translateY(-1px)}',
            '.h2q-sym.on{border-color:var(--amber);background:rgba(42,38,32,.12);color:var(--amber-bright,#dbd7dd)}',
            '.h2q-sym.dng{border-color:rgba(42,38,32,.65)}',
            '.h2q-sym.on.dng{border-color:#35332d;background:rgba(42,38,32,.14);color:var(--ink)}',
            '.h2q-more{display:block;width:100%;margin-top:7px;padding:8px;border:1px dashed var(--line);border-radius:9px;background:transparent;color:var(--amber);font-family:inherit;font-size:9px;letter-spacing:.05em;cursor:pointer}',
            '.h2q-more:hover{border-color:var(--amber-dim,#35332d)}',
            '.h2q-beginrow{margin-top:12px}',
            '.h2q-begin{width:100%}',
            '.h2q-begin[disabled]{opacity:.4}',
            '.h2q-pickline{font-size:9px;line-height:1.4;color:var(--ash);margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2q-empty{padding:12px;border:1px dashed var(--line);border-radius:10px;font-size:10px;line-height:1.5;color:var(--ash);margin-top:6px;text-align:center}',
            '.h2q-scale{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:5px}',
            '.h2q-opt.sc{justify-content:center;padding:10px 4px;font-size:13px}',
            '.h2q-opt.sc:nth-child(n+8){border-color:rgba(42,38,32,.45)}',
            '.h2q-conf{height:5px;border-radius:5px;background:var(--line);margin-top:8px;overflow:hidden}',
            '.h2q-conf i{display:block;height:100%;border-radius:5px;background:linear-gradient(90deg,var(--amber-dim,#35332d),var(--amber));transition:width .35s ease}',
            '.h2q-confrow{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:8px;letter-spacing:.08em;color:var(--ash);margin-top:3px}',
            '.h2q-confrow b{font-size:10px;font-weight:400;color:var(--amber-bright,#dbd7dd)}',
            '.h2q-card-warn{border:1px solid rgba(42,38,32,.45);border-radius:12px;padding:10px 12px;background:rgba(42,38,32,.06);margin-bottom:10px}',
            '.h2q-flag.call{color:var(--ink);padding-left:8px;border-left:2px solid #35332d}',
            '.h2q-flag.soon{color:var(--ink);padding-left:8px;border-left:2px solid var(--amber,#dbd7dd)}',
            '.h2q-flag.doctor{color:var(--text);padding-left:8px;border-left:2px solid var(--line)}',
            '.h2q-result .h2-card{margin-top:0}',
            '.h2q-dyn{border-top:1px dashed var(--line);margin-top:12px;padding-top:4px}',
            '.h2q-dyn-now{font-size:10px;line-height:1.5;color:var(--text);margin-top:4px}',
            '.h2q-dyn-now b{font-weight:400;color:var(--amber-bright,#dbd7dd)}',
            '.h2q-dyn-list{margin-top:5px}',
            '.h2q-dyn-row{display:flex;align-items:baseline;gap:8px;padding:4px 0;border-bottom:1px solid rgba(28,26,22,.04);font-size:9px;color:var(--ash)}',
            '.h2q-dyn-row span{min-width:70px}',
            '.h2q-dyn-row b{font-weight:400;color:var(--text);flex:1}',
            '.h2q-dyn-row i{font-style:normal;color:var(--ash)}',
            '.h2q-exam-syms{font-size:10px;line-height:1.45;color:var(--text);margin-top:3px}',
            '.h2q-exam-trend{font-size:9px;line-height:1.4;color:var(--ash);margin-top:4px}',
            '.h2q-exam-trend b{font-weight:400;color:var(--amber-bright,#dbd7dd)}',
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
            '.h2-lung>summary span:last-child{color:var(--amber)}',
            /* Профиль тела: развёрнутая карточка и бейдж ИМТ */
            '.h2w-head{display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:24px;margin:0 0 4px}',
            '.h2w-title{display:flex;align-items:center;gap:7px;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:12px;letter-spacing:.14em;color:var(--amber-bright,#dbd7dd);text-transform:uppercase;white-space:nowrap}',
            '.h2w-title svg{width:17px;height:17px;flex:0 0 auto;fill:none;stroke:var(--amber);stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round}',
            '.h2w-prof,.h2w-dyn{border-radius:16px;background:linear-gradient(160deg,rgba(42,38,32,.05),transparent 58%),var(--bg-panel-2);border-color:var(--line)}',
            '.h2-quickcard>.h2-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px;margin:0 0 10px}',
            '.h2w-sub{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:9px;letter-spacing:.08em;color:var(--amber-dim,#35332d);text-align:right;white-space:nowrap}',
            '.h2w-bmi{display:inline-flex;align-items:baseline;gap:5px;white-space:nowrap;min-width:0}',
            '.h2w-bmi .k{font-size:8px;letter-spacing:.12em;color:var(--ash)}',
            '.h2w-bmi b{font-size:19px;line-height:1;font-weight:500;color:var(--amber-bright,#dbd7dd)}',
            '.h2w-bmi .w{font-size:8px;color:var(--ash);white-space:nowrap}',
            '.h2w-bmi.off b{font-size:16px;color:var(--ash-dim,#6b6357)}',
            '.h2w-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;margin-top:10px}',
            '.h2w-grid .h2-fld{margin-top:0;min-width:0}',
            '.h2w-grid .h2-input{font-size:13px;padding:9px 10px;min-height:40px}',
            '.h2w-wide{grid-column:1/-1;min-width:0}',
            '.h2w-sex{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:11px}',
            '.h2w-sex .lbl{font-size:9px;letter-spacing:.08em;color:var(--ash);margin-right:2px}',
            '.h2w-sex .h2-grp{min-height:28px;padding:5px 9px;font-size:9px;flex:0 1 auto}',
            '.h2w-save{display:block;width:100%;flex:none;min-height:42px;margin-top:12px;font-size:11px;letter-spacing:.12em}',
            /* Динамика веса: статистика, график, запись */
            '.h2w-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:0;margin-top:11px}',
            '.h2w-st{min-width:0;padding:0 1px 0 8px;border-left:1px solid var(--line)}',
            '.h2w-st:first-child{border-left:0;padding-left:0}',
            '.h2w-st .k{font-size:8px;letter-spacing:.1em;color:var(--ash)}',
            '.h2w-st .v{font-size:17px;line-height:1.2;color:var(--amber-bright,#dbd7dd);margin-top:5px;white-space:nowrap;overflow:hidden;text-overflow:clip}',
            '.h2w-st .v .u{font-size:8px;color:var(--ash);margin-left:2px}',
            '.h2w-st .s{font-size:8px;line-height:1.3;color:var(--ash-dim,#6b6357);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2w-chart{display:block;width:100%;height:auto;margin-top:10px;overflow:visible}',
            '.h2w-chart text{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace}',
            '.h2w-chart .ax{fill:var(--ash,#6b6357);font-size:9.5px}',
            '.h2w-chart .gl{stroke:rgba(42,38,32,.10);stroke-width:1}',
            '.h2w-chart .goalline{stroke:var(--amber-dim,#35332d);stroke-width:1;stroke-dasharray:3 3}',
            '.h2w-chart .goaltext{fill:var(--amber,#dbd7dd);font-size:9px;letter-spacing:.04em}',
            '.h2w-chart .glow{fill:none;stroke:var(--ink);stroke-opacity:.14;stroke-width:6;stroke-linejoin:round;stroke-linecap:round}',
            '.h2w-chart .ln{fill:none;stroke:var(--amber,#dbd7dd);stroke-width:2;stroke-linejoin:round;stroke-linecap:round}',
            '.h2w-chart .pt{fill:#f1ebe0;stroke:var(--amber,#dbd7dd);stroke-width:1.6}',
            '.h2w-chart .pt.last{fill:var(--amber,#dbd7dd);stroke:var(--ink);stroke-width:1.2}',
            '.h2w-chart .halo{fill:var(--amber,#dbd7dd);opacity:.16}',
            '.h2w-chart .one{fill:var(--amber,#dbd7dd);font-size:11px}',
            '.h2w-note{font-size:9px;line-height:1.45;color:var(--ash);margin-top:8px}',
            '.h2w-empty{padding:12px 8px;border:1px dashed var(--line);border-radius:9px;font-size:10px;line-height:1.5;color:var(--ash);text-align:center;margin-top:10px}',
            '.h2w-rec{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:8px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}',
            '.h2w-rec .h2-fld{margin-top:0;min-width:0}',
            '.h2w-rec .h2-input{font-size:12px;padding:8px 9px;min-height:38px}',
            '.h2w-add{display:block;width:100%;flex:none;min-height:40px;margin-top:8px;font-size:10px;letter-spacing:.12em}',
            '.h2w-list{margin-top:12px}',
            '.h2w-lcap{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-size:8px;letter-spacing:.12em;color:var(--amber-dim,#35332d);margin-bottom:2px}',
            '.h2w-lcap .c{color:var(--ash-dim,#6b6357);letter-spacing:.04em}',
            '.h2w-lrow{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px dashed var(--line);font-size:10px}',
            '.h2w-lrow:last-child{border-bottom:none;padding-bottom:0}',
            '.h2w-ld{color:var(--ash);flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '.h2w-lv{color:var(--amber-bright,#dbd7dd);font-size:12px;white-space:nowrap}',
            '.h2w-lv .u{font-size:8px;color:var(--ash);margin-left:2px}',
            '.h2w-ldl{font-size:9px;color:var(--ash);min-width:44px;text-align:right;white-space:nowrap}',
            '.h2w-del{width:24px;height:24px;flex:0 0 24px;padding:0;border:1px solid transparent;border-radius:6px;background:transparent;color:var(--ash-dim,#6b6357);font-family:inherit;font-size:14px;line-height:1;cursor:pointer}',
            '.h2w-del:hover{border-color:var(--line-bright,#e0d7c8);color:var(--ink)}',
             '@media (max-width:380px){.h2w-st{padding-left:6px}.h2w-st .v{font-size:15px}.h2w-bmi b{font-size:17px}.h2w-lrow{gap:6px}}',
             /* Финальная полировка навигации и панелей всех четырёх вкладок. */
             '.h2-hub{padding:14px 13px 13px;background:linear-gradient(145deg,rgba(42,38,32,.07),transparent 52%),var(--bg-panel);border-color:rgba(42,38,32,.28)}',
             '.h2-hub .h2-head{align-items:center}',
             '.h2-hub .h2-title{font-size:14px;letter-spacing:.16em}',
             '.h2-hub .h2-privacy{margin-top:4px;max-width:38ch}',
             '.h2-tabs{gap:7px;margin-top:13px}',
             '.h2-tab{position:relative;min-height:126px;justify-content:flex-start;padding:11px 10px 10px;overflow:hidden;background:linear-gradient(160deg,rgba(28,26,22,.025),transparent 58%),var(--bg-panel)}',
             '.h2-tab:focus-visible{outline:2px solid var(--amber);outline-offset:2px}',
             '.h2-tab.on{box-shadow:inset 0 -2px 0 var(--amber),0 7px 20px rgba(248,244,235,.16)}',
             '.h2-tab svg{width:42px;height:42px;color:var(--amber);opacity:.86;margin-bottom:1px}',
             '.h2-tab.on svg{color:var(--amber-bright,#dbd7dd);opacity:1}',
             '.h2-tab-n{font-size:8px;line-height:1}',
             '.h2-tab-l{font-size:11px;letter-spacing:.09em;color:var(--text)}',
             '.h2-tab-d{font-size:8px;line-height:1.35;margin-top:auto;max-width:16ch;color:var(--ash)}',
             '.h2-subtab{animation:h2PaneIn .22s ease-out both}',
             '.h2-subcard{margin-bottom:10px;border-color:rgba(42,38,32,.2);box-shadow:0 8px 22px rgba(248,244,235,.08)}',
             '.h2-subcard>.h2-head{padding-bottom:8px;border-bottom:1px solid rgba(28,26,22,.05)}',
             '.h2-subcard>.h2-head .h2-title{font-size:11px;letter-spacing:.14em}',
             '.h2-subcard-body{padding-top:2px}',
             '.h2-problem{padding:13px 13px 14px;background:linear-gradient(145deg,rgba(42,38,32,.1),transparent 60%),var(--bg-panel-2);border-color:rgba(42,38,32,.36)}',
             '.h2-problem .h2-sub{font-size:10px;line-height:1.55}',
             '.h2-row-wrap .h2-btn{min-height:40px}',
             '@keyframes h2PaneIn{from{opacity:.45;transform:translateY(4px)}to{opacity:1;transform:none}}',
             '@media (max-width:380px){.h2-tab{min-height:116px;padding:9px 8px}.h2-tab svg{width:36px;height:36px}.h2-tab-l{font-size:10px}.h2-tab-d{font-size:7px}}',
             '@media (prefers-reduced-motion:reduce){.h2-subtab{animation:none}}'
        ];
    CSS_KB = A.concat([h2SubtabCss(), h2EnergyCss(), h2InfoCss()]).join("\n");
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
        /* Профиль тела теперь всегда развёрнут; лист «Изменить» больше не нужен. */
        profDraft: {},
        /* Черновик формы «Записать вес»: кг и дата (пустая = сегодня). */
        wlog: { kg: "", d: "" },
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
        var n = numOrNull(t);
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

    function miniValHtml(val, unit) {
        return '<div class="v">' + esc(val) + (unit ? '<span class="u">' + esc(unit) + '</span>' : "") + '</div>';
    }

    /* ===================== ПРОФИЛЬ ТЕЛА И ДИНАМИКА ВЕСА =====================
       Профиль (вес, цель, рост, возраст, температура, пол, ИМТ) теперь
       развёрнут прямо во вкладке «Данные» — без листа «Изменить».
       Рядом живёт журнал веса: state.modules.health2.profile.weightLog =
       [{ d: "YYYY-MM-DD", kg: Number }] и необязательная цель weightGoal
       (строкой, как weight). Всё это нормализует normProfile(), поэтому
       сохранение/загрузка/бэкапы state не меняются.
       ======================================================================= */

    function kgStr(n) {
        return String(Math.round(num(n, 0) * 10) / 10).replace(".", ",");
    }

    /* В отличие от num(v, null) (при ошибке разбора он вернёт 0),
       numOrNull возвращает null — для необязательных полей профиля. */
    function numOrNull(v) {
        var n = typeof v === "number" ? v : parseFloat(String(v == null ? "" : v).replace(",", "."));
        return isFinite(n) ? n : null;
    }

    function bmiData(weight, height) {
        var w = numOrNull(weight), hm = numOrNull(height);
        if (w === null || hm === null || w <= 0 || hm <= 0) return null;
        var m = hm / 100, v = Math.round((w / (m * m)) * 10) / 10;
        if (!isFinite(v) || v <= 0) return null;
        var s;
        if (v < 18.5) s = "недостаточный вес";
        else if (v < 25) s = "норма";
        else if (v < 30) s = "избыточный вес";
        else s = "ожирение";
        return { v: v, s: s };
    }

    /* Точки для графика: журнал замеров; если журнал пуст (старые данные
       или только что указанный вес) — одна точка из profile.weight. */
    function weightSeries(p) {
        var log = arrOf(p && p.weightLog), out = [], i;
        for (i = 0; i < log.length; i++) out.push({ d: log[i].d, kg: log[i].kg });
        if (!out.length) {
            var cur = numOrNull(p && p.weight);
            if (cur !== null) out.push({ d: todayStr(), kg: Math.round(cur * 10) / 10 });
        }
        return out;
    }

    function isoDayLabel(d) {
        var s = String(d || "");
        return s.length === 10 ? s.slice(8, 10) + "." + s.slice(5, 7) + "." + s.slice(2, 4) : s;
    }

    function diffKgText(delta) {
        var d = Math.round(num(delta, 0) * 10) / 10;
        if (Math.abs(d) < 0.05) return "0,0";
        return (d < 0 ? "−" : "+") + kgStr(Math.abs(d));
    }

    function goalNote(nowKg, goalKg) {
        var rem = Math.round((nowKg - goalKg) * 10) / 10;
        if (Math.abs(rem) < 0.05) return "цель достигнута";
        if (rem > 0) return "ещё −" + kgStr(rem) + " кг";
        return "ниже цели на " + kgStr(-rem) + " кг";
    }

    /* SVG-график веса: янтарная линия, мягкая заливка, сетка, цель. */
    function weightChartSvg(points, goalKg) {
        if (!points || !points.length) return "";
        var W = 340, H = 138, L = 38, R = 12, T = 14, B = 24, i;
        var vals = [], mn, mx, midV, padV, t0, t1;
        for (i = 0; i < points.length; i++) vals.push(points[i].kg);
        if (goalKg !== null) vals.push(goalKg);
        mn = Math.min.apply(null, vals);
        mx = Math.max.apply(null, vals);
        if (mx - mn < 1) { midV = (mx + mn) / 2; mn = midV - 0.5; mx = midV + 0.5; }
        else { padV = (mx - mn) * 0.12; mn -= padV; mx += padV; }
        mn = Math.floor(mn * 2) / 2;
        mx = Math.ceil(mx * 2) / 2;
        if (mx <= mn) mx = mn + 1;
        t0 = Date.parse(points[0].d + "T00:00:00Z");
        t1 = Date.parse(points[points.length - 1].d + "T00:00:00Z");
        if (!isFinite(t0)) t0 = 0;
        if (!isFinite(t1)) t1 = t0;
        var px0 = L, px1 = W - R, py0 = T, py1 = H - B;
        function xAt(s) {
            if (points.length <= 1 || t1 <= t0) return (px0 + px1) / 2;
            var ms = Date.parse(String(s) + "T00:00:00Z");
            if (!isFinite(ms)) ms = t0;
            return px0 + (ms - t0) / (t1 - t0) * (px1 - px0);
        }
        function yAt(v) { return py1 - (v - mn) / (mx - mn) * (py1 - py0); }
        function r1(n) { return Math.round(n * 10) / 10; }
        var aria = "График динамики веса: " + points.length + " " + pluralRu(points.length, "замер", "замера", "замеров") +
            ", от " + kgStr(points[0].kg) + " до " + kgStr(points[points.length - 1].kg) + " кг";
        var out = '<svg class="h2w-chart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="xMidYMid meet" role="img" aria-label="' + esc(aria) + '">';
        out += '<defs><linearGradient id="h2wGrad" x1="0" y1="0" x2="0" y2="1">' +
            '<stop offset="0" stop-color="#dbd7dd" stop-opacity=".26"></stop>' +
            '<stop offset="1" stop-color="#dbd7dd" stop-opacity="0"></stop></linearGradient></defs>';
        for (i = 0; i < 3; i++) {
            var gv = mn + (mx - mn) * (i / 2), gy = r1(yAt(gv));
            out += '<line class="gl" x1="' + px0 + '" y1="' + gy + '" x2="' + px1 + '" y2="' + gy + '"></line>';
            out += '<text class="ax" x="' + (L - 6) + '" y="' + r1(gy + 3.2) + '" text-anchor="end">' + esc(kgStr(gv)) + '</text>';
        }
        if (goalKg !== null) {
            var gyy = r1(yAt(goalKg));
            out += '<line class="goalline" x1="' + px0 + '" y1="' + gyy + '" x2="' + px1 + '" y2="' + gyy + '"></line>';
            out += '<text class="goaltext" x="' + (px1 - 2) + '" y="' + r1(gyy - 4) + '" text-anchor="end">ЦЕЛЬ ' + esc(kgStr(goalKg)) + '</text>';
        }
        var xy = [], dline = "", darea = "";
        for (i = 0; i < points.length; i++) {
            var px = r1(xAt(points[i].d)), py = r1(yAt(points[i].kg));
            xy.push({ x: px, y: py, d: points[i].d, kg: points[i].kg });
            dline += (i ? "L" : "M") + px + " " + py + " ";
        }
        dline = dline.replace(/\s+/g, " ").trim();
        if (xy.length > 1) {
            darea = "M" + xy[0].x + " " + py1 + " L" + xy[0].x + " " + xy[0].y;
            for (i = 1; i < xy.length; i++) darea += " L" + xy[i].x + " " + xy[i].y;
            darea += " L" + xy[xy.length - 1].x + " " + py1 + " Z";
            out += '<path class="area" d="' + darea + '" fill="url(#h2wGrad)"></path>';
            out += '<path class="glow" d="' + dline + '"></path>';
            out += '<path class="ln" d="' + dline + '"></path>';
        }
        var step = xy.length > 30 ? Math.ceil(xy.length / 30) : 1;
        for (i = 0; i < xy.length; i++) {
            var isLast = i === xy.length - 1;
            if (!isLast && xy.length > 30 && i % step !== 0) continue;
            if (isLast && xy.length > 1) out += '<circle class="halo" cx="' + xy[i].x + '" cy="' + xy[i].y + '" r="7"></circle>';
            out += '<circle class="pt' + (isLast ? " last" : "") + '" cx="' + xy[i].x + '" cy="' + xy[i].y + '" r="' +
                (xy.length === 1 ? 4 : (isLast ? 3.8 : 2.5)) + '"><title>' +
                esc(fmtDay(xy[i].d) + " · " + kgStr(xy[i].kg) + " кг") + '</title></circle>';
        }
        if (xy.length === 1) {
            out += '<text class="one" x="' + xy[0].x + '" y="' + r1(Math.max(py0 + 10, xy[0].y - 11)) + '" text-anchor="middle">' +
                esc(kgStr(xy[0].kg) + " кг") + '</text>';
            out += '<text class="ax" x="' + r1((px0 + px1) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(isoDayLabel(points[0].d)) + '</text>';
        } else {
            out += '<text class="ax" x="' + px0 + '" y="' + (H - 6) + '" text-anchor="start">' + esc(isoDayLabel(points[0].d)) + '</text>';
            out += '<text class="ax" x="' + px1 + '" y="' + (H - 6) + '" text-anchor="end">' + esc(isoDayLabel(points[points.length - 1].d)) + '</text>';
            if (t1 - t0 > 60 * 86400000) {
                var tl = isoDayLabel(new Date((t0 + t1) / 2).toISOString().slice(0, 10));
                out += '<text class="ax" x="' + r1((px0 + px1) / 2) + '" y="' + (H - 6) + '" text-anchor="middle">' + esc(tl) + '</text>';
            }
        }
        out += '</svg>';
        return out;
    }

    /* Профиль тела: всегда развёрнутая карточка с полями и кнопкой сохранения. */
    var H2_SECTION_ICONS = {
        body: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5.5" r="2.6"/><path d="M6.5 20v-3.5a5.5 5.5 0 0 1 11 0V20"/><path d="M9 13.5h6"/></svg>',
        scale: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M12 7v4"/><path d="M8.5 17h7"/></svg>',
        drop: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3s6 6.6 6 11a6 6 0 0 1-12 0c0-4.4 6-11 6-11Z"/><path d="M9.5 14.5a2.7 2.7 0 0 0 2.5 2.3"/></svg>',
        steps: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4.5c1.7 0 2.6 1.4 2.4 3.2-.2 1.6-.7 3-2.6 3S5 9.6 5 7.6c0-1.8 1.2-3.1 3-3.1Z"/><path d="M6.6 13.2h3.1v2.9H6.6z"/><path d="M16 11c1.6 0 2.4 1.3 2.2 3-.2 1.4-.6 2.7-2.4 2.7s-2.7-1-2.7-2.8c0-1.6 1.2-2.9 2.9-2.9Z"/><path d="M14.7 19.3h2.9v1.7h-2.9z"/></svg>',
        diary: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5h11a2.5 2.5 0 0 1 2.5 2.5v12.5H7.5A2.5 2.5 0 0 1 5 17V4.5Z"/><path d="M5 17a2.5 2.5 0 0 1 2.5-2.5h11"/><path d="M8.5 8h6M8.5 11h4"/></svg>'
    };
    function h2SecTitle(icon, label) {
        return '<span class="h2w-title">' + (H2_SECTION_ICONS[icon] || "") + '<span>' + esc(label) + '</span></span>';
    }

    function profileCardHtml(weight, height, age, sex, temp, goal) {
        var b = bmiData(weight, height);
        var hh = [];
        hh.push('<div class="h2-card h2w-prof" data-hd="profile">');
        hh.push('<div class="h2w-head">' + h2SecTitle("body", "ПРОФИЛЬ ТЕЛА") +
            '<span class="h2w-bmi' + (b ? "" : " off") + '" data-h2bmi="1"><span class="k">ИМТ</span><b>' + (b ? esc(kgStr(b.v)) : "—") + '</b>' +
            (b ? '<span class="w">' + esc(b.s) + '</span>' : "") + '</span></div>');
        hh.push('<div class="h2w-grid">');
        hh.push(dataRowHtml("ВЕС, КГ", "weight", weight, "кг", "72,5"));
        hh.push(dataRowHtml("ЦЕЛЬ, КГ", "weightGoal", goal, "кг", "70"));
        hh.push(dataRowHtml("РОСТ, СМ", "height", height, "см", "175"));
        hh.push(dataRowHtml("ВОЗРАСТ, ЛЕТ", "age", age, "лет", "30"));
        hh.push('<div class="h2w-wide">' + dataRowHtml("ТЕМПЕРАТУРА, °C", "temp", temp, "°C", "36,6") + '</div>');
        hh.push('</div>');
        hh.push('<div class="h2w-sex"><span class="lbl">ПОЛ</span>');
        hh.push('<button type="button" class="h2-grp' + (sex === "m" ? " on" : "") + '" data-act="hsex" data-sex="m" aria-pressed="' + (sex === "m" ? "true" : "false") + '">МУЖ.</button>');
        hh.push('<button type="button" class="h2-grp' + (sex === "f" ? " on" : "") + '" data-act="hsex" data-sex="f" aria-pressed="' + (sex === "f" ? "true" : "false") + '">ЖЕН.</button>');
        hh.push('<button type="button" class="h2-grp' + (!sex ? " on" : "") + '" data-act="hsex" data-sex="" aria-pressed="' + (!sex ? "true" : "false") + '">НЕ УКАЗЫВАТЬ</button>');
        hh.push('</div>');
        hh.push('<button type="button" class="h2-btn h2-btn-main h2w-save" data-act="hsave">СОХРАНИТЬ</button>');
        hh.push('</div>');
        return hh.join("");
    }

    /* Динамика веса: старт / сейчас / Δ / цель, SVG-график, запись замера,
       последние замеры. */
    function weightCardHtml(p, pts, curKg, goalKg) {
        var hh = [], i;
        var log = arrOf(p && p.weightLog);
        var subHeading = goalKg !== null ? "ЦЕЛЬ " + kgStr(goalKg) + " КГ" :
            (log.length ? log.length + " " + String(pluralRu(log.length, "замер", "замера", "замеров")).toUpperCase() : "ЖУРНАЛ ЗАМЕРОВ");
        hh.push('<div class="h2-card h2w-dyn" data-hd="weight">');
        hh.push('<div class="h2w-head">' + h2SecTitle("scale", "ДИНАМИКА ВЕСА") + '<span class="h2w-sub">' + esc(subHeading) + '</span></div>');
        if (!pts.length) {
            hh.push('<div class="h2w-empty">Вес пока не указан. Запишите первый замер — здесь появятся старт, график и изменение в килограммах.' +
                (goalKg !== null ? ' Цель: ' + esc(kgStr(goalKg)) + ' кг.' : '') + '</div>');
        } else {
            var start = pts[0].kg, nowKg = curKg !== null ? curKg : pts[pts.length - 1].kg;
            var diff = Math.round((nowKg - start) * 10) / 10;
            var diffNote = Math.abs(diff) < 0.05 ? "без изменений" : (diff < 0 ? "снижение" : "набор");
            var bmi = bmiData(nowKg, p.height);
            hh.push('<div class="h2w-stats">');
            hh.push('<div class="h2w-st"><div class="k">СТАРТ</div><div class="v">' + esc(kgStr(start)) + '<span class="u">кг</span></div><div class="s">' + esc(isoDayLabel(pts[0].d)) + '</div></div>');
            hh.push('<div class="h2w-st"><div class="k">СЕЙЧАС</div><div class="v">' + esc(kgStr(nowKg)) + '<span class="u">кг</span></div><div class="s">' + (bmi ? "ИМТ " + esc(kgStr(bmi.v)) : "ИМТ —") + '</div></div>');
            hh.push('<div class="h2w-st"><div class="k">Δ</div><div class="v">' + esc(diffKgText(diff)) + '<span class="u">кг</span></div><div class="s">' + esc(diffNote) + '</div></div>');
            hh.push('<div class="h2w-st"><div class="k">ЦЕЛЬ</div>');
            if (goalKg === null) {
                hh.push('<div class="v">—</div><div class="s">не задана</div>');
            } else {
                hh.push('<div class="v">' + esc(kgStr(goalKg)) + '<span class="u">кг</span></div><div class="s">' + esc(goalNote(nowKg, goalKg)) + '</div>');
            }
            hh.push('</div></div>');
            hh.push(weightChartSvg(pts, goalKg));
            if (pts.length === 1) hh.push('<div class="h2w-note">Пока одна точка. Добавьте следующий замер — линия покажет динамику.</div>');
        }
        var wl = UI.wlog || {};
        hh.push('<div class="h2w-rec">');
        hh.push('<label class="h2-fld"><span>ЗАПИСАТЬ ВЕС, КГ</span><input class="h2-input" type="number" inputmode="decimal" step="0.1" min="20" max="350" data-hin="wlog" value="' +
            esc(wl.kg || "") + '" placeholder="' + esc(curKg !== null ? kgStr(curKg) : "72,5") + '" aria-label="Новый замер веса, кг" autocomplete="off"></label>');
        hh.push('<label class="h2-fld"><span>ДАТА ЗАМЕРА</span><input class="h2-input" type="date" data-hin="wlogdate" value="' +
            esc(wl.d || todayStr()) + '" max="' + todayStr() + '" aria-label="Дата замера веса"></label>');
        hh.push('</div>');
        hh.push('<button type="button" class="h2-btn h2-btn-main h2w-add" data-act="wlogadd">ЗАПИСАТЬ ВЕС</button>');
        if (log.length) {
            hh.push('<div class="h2w-list">');
            hh.push('<div class="h2w-lcap"><span>ПОСЛЕДНИЕ ЗАМЕРЫ</span><span class="c">' + log.length + ' ' + esc(pluralRu(log.length, "замер", "замера", "замеров")) + '</span></div>');
            for (i = log.length - 1; i >= 0 && i >= log.length - 5; i--) {
                var e = log[i];
                var prev = i > 0 ? log[i - 1].kg : null;
                hh.push('<div class="h2w-lrow">');
                hh.push('<span class="h2w-ld">' + esc(fmtDay(e.d) + " " + e.d.slice(0, 4)) + '</span>');
                hh.push('<span class="h2w-lv">' + esc(kgStr(e.kg)) + '<span class="u">кг</span></span>');
                hh.push('<span class="h2w-ldl">' + (prev === null ? "старт" : esc(diffKgText(e.kg - prev))) + '</span>');
                hh.push('<button type="button" class="h2w-del" data-act="wlogdel" data-d="' + esc(e.d) + '" title="Удалить замер" aria-label="Удалить замер за ' +
                    esc(fmtDay(e.d)) + '">×</button>');
                hh.push('</div>');
            }
            hh.push('</div>');
        }
        hh.push('</div>');
        return hh.join("");
    }

    /* Живой пересчёт ИМТ в шапке профиля, пока пользователь печатает вес/рост. */
    function refreshBmiPreview() {
        try {
            var panel = panelEl();
            if (!panel || !panel.querySelector) return;
            var box = panel.querySelector('[data-h2bmi="1"]');
            if (!box) return;
            var wEl = panel.querySelector('[data-hin="weight"]'), hEl = panel.querySelector('[data-hin="height"]');
            var b = bmiData(wEl ? wEl.value : "", hEl ? hEl.value : "");
            var bv = box.querySelector("b"), bw = box.querySelector(".w");
            if (bv) bv.textContent = b ? kgStr(b.v) : "—";
            if (bw) bw.textContent = b ? b.s : "";
            if (b) box.className = "h2w-bmi"; else box.className = "h2w-bmi off";
        } catch (e) {}
    }

    /* Записать замер веса (кнопка «Записать вес»). Дата — из формы,
       по умолчанию сегодня; будущие даты не принимаем. */
    function addWeightLog() {
        var wl = UI.wlog || {};
        var kg = num(String(wl.kg == null ? "" : wl.kg).replace(",", "."), null);
        if (kg === null || kg < 20 || kg > 350) { toast("ВЕС: ОТ 20 ДО 350 КГ"); return; }
        kg = Math.round(kg * 10) / 10;
        var td = todayStr();
        var d = DATE_RE.test(String(wl.d || "")) ? String(wl.d) : td;
        if (d > td) { toast("ДАТА ЗАМЕРА — НЕ В БУДУЩЕМ"); return; }
        var root = objOf(readRoot());
        if (!root) return;
        var mod = objOf(objOf(root).modules);
        if (!mod) { mod = {}; root.modules = mod; }
        var m = objOf(mod.health2);
        var p = normProfile(m.profile);
        var log = p.weightLog.slice(), i, prevLatest = "", hit = false;
        for (i = 0; i < log.length; i++) if (log[i].d > prevLatest) prevLatest = log[i].d;
        /* Если журнала ещё нет, а текущий вес указан — он «на сегодня». */
        if (!prevLatest && p.weight !== "") prevLatest = td;
        for (i = 0; i < log.length; i++) if (log[i].d === d) { log[i] = { d: d, kg: kg }; hit = true; }
        if (!hit) log.push({ d: d, kg: kg });
        log.sort(function (a, b) { return a.d < b.d ? -1 : (a.d > b.d ? 1 : 0); });
        p.weightLog = log;
        if (d >= prevLatest) p.weight = String(kg);
        p = normProfile(p);
        var health = objOf(root.health);
        if (!health) health = {};
        if (p.weight) health.weight = p.weight; else delete health.weight;
        root.health = health;
        m.profile = p;
        m.ver = STATE_VERSION;
        mod.health2 = m;
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        UI.wlog = { kg: "", d: td };
        click(480);
        toast("ВЕС ЗАПИСАН: " + kgStr(kg) + " КГ");
        DOM.lastHtml = "";
        render();
    }

    /* Убрать ошибочный замер (крестик в списке). Текущий вес не меняем. */
    function removeWeightLog(d) {
        d = String(d || "");
        if (!DATE_RE.test(d)) return;
        var root = objOf(readRoot());
        if (!root) return;
        var mod = objOf(objOf(root).modules);
        var m = objOf(mod.health2);
        var p = normProfile(m.profile);
        var log = p.weightLog.slice(), i, idx = -1;
        for (i = 0; i < log.length; i++) if (log[i].d === d) { idx = i; break; }
        if (idx < 0) return;
        log.splice(idx, 1);
        p.weightLog = log;
        p = normProfile(p);
        m.profile = p;
        m.ver = STATE_VERSION;
        mod.health2 = m;
        try { if (typeof window.saveState === "function") window.saveState(); } catch (e) {}
        click(320);
        toast("ЗАМЕР УДАЛЁН");
        DOM.lastHtml = "";
        render();
    }

    function dataTabHtml(st) {
        var root = objOf(readRoot());
        var h = root ? objOf(root.health) : {};
        var p = todayProfile(root);
        var hh = [];
        var dr = UI.profDraft || {};
        function pick(key, fallback) {
            return Object.prototype.hasOwnProperty.call(dr, key) ? dr[key] : fallback;
        }
        var weight = pick("weight", p.weight || (h && h.weight != null ? String(h.weight) : ""));
        var height = pick("height", p.height || (h && h.height != null ? String(h.height) : ""));
        var age = pick("age", p.age || (h && h.age != null ? String(h.age) : ""));
        var temp = pick("temp", p.temp);
        var goal = pick("weightGoal", p.weightGoal || "");
        var sex = p.sex || (h && (h.sex === "m" || h.sex === "f") ? h.sex : "");
        /* 1. Профиль тела — развёрнут сразу, без кнопки «Изменить» и листа. */
        hh.push(profileCardHtml(weight, height, age, sex, temp, goal));

        /* 2. Динамика веса: статистика, график, запись замера. */
        var pts = weightSeries(p);
        var curKg = numOrNull(p.weight);
        var goalKg = numOrNull(p.weightGoal);
        hh.push(weightCardHtml(p, pts, curKg, goalKg));

        return hh.join("");
    }

    function h2WeekdayShort(ds) {
        var a = String(ds || "").split("-");
        var d = new Date(num(a[0], 1970), Math.max(0, num(a[1], 1) - 1), num(a[2], 1));
        return ["ВС", "ПН", "ВТ", "СР", "ЧТ", "ПТ", "СБ"][d.getDay()] || "";
    }

    function h2Plural(n, one, few, many) {
        var v = Math.abs(Math.round(num(n, 0))) % 100, d = v % 10;
        if (v > 10 && v < 20) return many;
        if (d === 1) return one;
        if (d >= 2 && d <= 4) return few;
        return many;
    }

    /* Питание: компактная сводка калорий, ниже — живой дневник calories.js. */
    function nutritionTabHtml(st) {
        var v = caloriesVals(), kcal = v.kcal, norm = v.norm;
        var hasKcal = kcal !== null && isFinite(kcal) && kcal >= 0;
        var hasNorm = norm !== null && isFinite(norm) && norm > 0;
        var pct = 0;
        if (hasKcal && hasNorm) pct = Math.max(0, Math.min(100, Math.round(kcal / norm * 100)));
        var h = [];
        h.push('<div class="h2-card h2n-kcal">');
        h.push('<div class="h2-head"><span class="h2-title">КАЛОРИИ СЕГОДНЯ</span><span class="h2-sub">' +
            (hasNorm ? 'НОРМА ' + h2GroupNum(norm) + ' ККАЛ' : 'НОРМА НЕ ЗАДАНА') + '</span></div>');
        h.push('<div class="h2n-kcal-top"><div class="h2n-kcal-big"><b>' + (hasKcal ? h2GroupNum(kcal) : "—") + '</b><span>ккал съедено</span></div>');
        if (hasKcal && hasNorm) {
            var left = Math.round(norm - kcal);
            h.push('<div class="h2n-kcal-norm">осталось <b>' + (left > 0 ? h2GroupNum(left) : "0") + '</b> ккал</div>');
        } else {
            h.push('<div class="h2n-kcal-norm">' + (hasKcal ? 'норма не задана' : 'пока пусто') + '</div>');
        }
        h.push('</div>');
        h.push('<div class="h2n-kcal-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '" aria-label="Калории за сегодня"><i style="width:' + pct + '%"></i></div>');
        h.push('<div class="h2n-kcal-foot"><span>Дневник, поиск по базе и оценка порций — ниже.</span>' +
            (hasKcal && hasNorm && kcal > norm ? '<b>выше нормы</b>' : (hasKcal && hasNorm && pct >= 100 ? '<b>норма достигнута</b>' : '')) + '</div>');
        h.push('</div>');
        h.push('<div class="h2n-calhead"><span>Дневник питания</span><i class="h2n-calhead-line"></i></div>');
        return h.join("");
    }

    /* Водный баланс: кольцо прогресса, стаканы, мл и столбики за 7 дней. */
    function waterTabHtml(st) {
        var root = objOf(readRoot());
        var p = todayProfile(root);
        var waterVal = Math.max(0, Math.round(num(waterGlasses(root, p.water), 0)));
        var goal = Math.max(1, Math.round(num(GLASS_GOAL, 8)));
        var goalMl = goal * GLASS_ML;
        var ml = waterVal * GLASS_ML;
        var pct = Math.max(0, Math.min(100, Math.round(waterVal / goal * 100)));
        var C = 2 * Math.PI * 50;
        var off = C * (1 - pct / 100);
        var m = caloriesMod(), today = todayStr(), i, ds, dayMl, maxMl = goalMl;
        var vals = [], bars = "", v, hp, cls;
        for (i = 0; i < 7; i++) {
            ds = addDays(today, i - 6);
            dayMl = (m && typeof m.waterOf === "function") ? Math.max(0, num(m.waterOf(ds), 0)) : (i === 6 ? ml : 0);
            vals.push({ ds: ds, ml: dayMl });
            if (dayMl > maxMl) maxMl = dayMl;
        }
        for (i = 0; i < 7; i++) {
            v = vals[i];
            hp = Math.round(v.ml / maxMl * 100);
            cls = "h2n-wbar" + (i === 6 ? " today" : "") + (v.ml >= goalMl && goalMl > 0 ? " done" : "") + (v.ml <= 0 ? " zero" : "");
            bars += '<div class="' + cls + '" title="' + esc(v.ds + " · " + h2GroupNum(v.ml) + " мл") + '">' +
                '<div class="h2n-wbar-track"><i style="height:' + hp + '%"></i></div>' +
                '<span class="h2n-wbar-l">' + h2WeekdayShort(v.ds) + '</span></div>';
        }
        var litres = (goalMl / 1000).toFixed(goalMl % 1000 === 0 ? 0 : 1).replace(".", ",");
        var h = [];
        h.push('<div class="h2-card h2n-fluid h2n-watercard">');
        h.push('<div class="h2-head"><span class="h2-title">ВОДНЫЙ БАЛАНС</span><span class="h2-sub">СЕГОДНЯ · ЦЕЛЬ ' + goal + ' СТАКАНОВ</span></div>');
        h.push('<div class="h2n-fluid-main">');
        h.push('<div class="h2n-ring" role="img" aria-label="Выпито ' + waterVal + ' из ' + goal + ' стаканов воды">');
        h.push('<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="h2nWGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbd7dd"/><stop offset="1" stop-color="#dbd7dd"/></linearGradient></defs>');
        h.push('<circle class="h2n-ring-bg" cx="60" cy="60" r="50"/>');
        h.push('<circle class="h2n-ring-fg" cx="60" cy="60" r="50" stroke="url(#h2nWGrad)" stroke-dasharray="' + C.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" transform="rotate(-90 60 60)"/>');
        h.push('</svg>');
        h.push('<div class="h2n-ring-c"><b>' + esc(waterVal) + '</b><i>/ ' + goal + '</i><span>стаканов</span></div>');
        h.push('</div>');
        h.push('<div class="h2n-fluid-info">');
        h.push('<div class="h2n-fluid-big"><b>' + h2GroupNum(ml) + '</b><span>мл</span></div>');
        h.push('<div class="h2n-fluid-hint">Выпито сегодня</div>');
        h.push('<div class="h2n-fluid-goal">' + (waterVal >= goal ? "Цель достигнута — отличный темп" :
            "Ещё " + (goal - waterVal) + " " + h2Plural(goal - waterVal, "стакан", "стакана", "стаканов") + " до цели") + '</div>');
        h.push('</div></div>');
        h.push('<div class="h2n-fluid-acts">');
        h.push('<button type="button" class="h2n-fluid-btn minus" data-act="hwater" data-d="-1" aria-label="Убрать стакан воды"' + (waterVal > 0 ? '' : ' disabled') + '><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.6"/><path d="M6.4 10h7.2"/></svg><span>стакан</span></button>');
        h.push('<button type="button" class="h2n-fluid-btn plus" data-act="hwater" data-d="1" aria-label="Добавить стакан воды"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.6"/><path d="M6.4 10h7.2M10 6.4v7.2"/></svg><span>стакан</span></button>');
        h.push('</div>');
        h.push('<div class="h2n-week"><div class="h2n-week-h"><span>7 дней</span><b>цель ' + h2GroupNum(goalMl) + ' мл</b></div>');
        h.push('<div class="h2n-week-bars">' + bars + '</div></div>');
        h.push('<div class="h2n-fluid-note">Стакан = ' + GLASS_ML + ' мл, цель — ' + esc(litres) + ' л в день. Счётчик общий с дневником питания: вода, добавленная там, учитывается и здесь.</div>');
        h.push('</div>');
        return h.join("");
    }

    /* Шаги и статистика: цель 8 000, оценка ккал/км, ручной ввод и быстрые кнопки. */
    function stepsTabHtml(st) {
        var root = objOf(readRoot());
        var p = todayProfile(root);
        var steps = Math.max(0, Math.round(num(p.steps, 0)));
        if (steps > 100000) steps = 100000;
        var goal = 8000;
        var pct = Math.max(0, Math.min(100, Math.round(steps / goal * 100)));
        var C = 2 * Math.PI * 50;
        var off = C * (1 - pct / 100);
        var leftSteps = Math.max(0, goal - steps);
        var kcal = Math.round(steps * 0.04);
        var km = (steps * 0.00075).toFixed(2).replace(".", ",");
        var h = [];
        h.push('<div class="h2-card h2n-fluid h2n-stepscard">');
        h.push('<div class="h2-head"><span class="h2-title">ШАГИ И АКТИВНОСТЬ</span><span class="h2-sub">СЕГОДНЯ · ЦЕЛЬ ' + h2GroupNum(goal) + '</span></div>');
        h.push('<div class="h2n-fluid-main">');
        h.push('<div class="h2n-ring h2n-ring-steps" role="img" aria-label="Шаги: ' + steps + ' из ' + goal + '">');
        h.push('<svg viewBox="0 0 120 120" aria-hidden="true"><defs><linearGradient id="h2nSGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#dbd7dd"/><stop offset="1" stop-color="#dbd7dd"/></linearGradient></defs>');
        h.push('<circle class="h2n-ring-bg" cx="60" cy="60" r="50"/>');
        h.push('<circle class="h2n-ring-fg" cx="60" cy="60" r="50" stroke="url(#h2nSGrad)" stroke-dasharray="' + C.toFixed(2) + '" stroke-dashoffset="' + off.toFixed(2) + '" transform="rotate(-90 60 60)"/>');
        h.push('</svg>');
        h.push('<div class="h2n-ring-c"><b>' + h2GroupNum(steps) + '</b><i>/ ' + h2GroupNum(goal) + '</i><span>шагов</span></div>');
        h.push('</div>');
        h.push('<div class="h2n-fluid-info">');
        h.push('<div class="h2n-fluid-big"><b>' + pct + '%</b><span>цели</span></div>');
        h.push('<div class="h2n-fluid-hint">Дневной прогресс</div>');
        h.push('<div class="h2n-fluid-goal">' + (leftSteps === 0 ? "Цель достигнута — так держать" :
            "Осталось " + h2GroupNum(leftSteps) + " " + h2Plural(leftSteps, "шаг", "шага", "шагов")) + '</div>');
        h.push('</div></div>');
        h.push('<div class="h2n-stats">' +
            '<div class="h2n-stat"><b>≈ ' + h2GroupNum(kcal) + '</b><span>ккал сгорело</span></div>' +
            '<div class="h2n-stat"><b>≈ ' + esc(km) + '</b><span>км пройдено</span></div>' +
            '<div class="h2n-stat"><b>' + (leftSteps === 0 ? "Готово" : h2GroupNum(leftSteps)) + '</b><span>шагов до цели</span></div>' +
            '</div>');
        h.push('<div class="h2n-step-form">');
        h.push('<label class="h2n-step-label" for="h2StepsInp">Записать шаги за сегодня</label>');
        h.push('<div class="h2n-step-row">');
        h.push('<input class="h2n-step-inp" id="h2StepsInp" type="number" inputmode="numeric" pattern="[0-9]*" min="0" max="100000" step="1" data-hin="steps" value="' +
            esc(steps ? String(steps) : "") + '" placeholder="0" aria-label="Шаги сегодня">');
        h.push('<button type="button" class="h2n-chipbtn" data-act="hsteps" data-d="-500" aria-label="Убрать 500 шагов">−500</button>');
        h.push('<button type="button" class="h2n-chipbtn" data-act="hsteps" data-d="500" aria-label="Добавить 500 шагов">+500</button>');
        h.push('<button type="button" class="h2n-chipbtn" data-act="hsteps" data-d="1000" aria-label="Добавить 1000 шагов">+1 000</button>');
        h.push('</div>');
        h.push('<div class="h2n-fluid-note">Введите число вручную или добавьте шаги кнопками. При подключённом Health Connect шаги синхронизируются автоматически.</div>');
        h.push('</div>');
        h.push('</div>');
        return h.join("");
    }

    /* Подвкладка «Сон и давление»: статистика, графики и справки уехали
       в «Отчёты». Ввод сна/давления и трекер сна — живые слоты index.html
       и карточка #slp-card (js/features/sleep/sleep_ui.js). */
    function sleepTabHtml(st) {
        return "";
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
    var SV_VERSION = 2;
    var SV_MAX_SYMS = 16;
    var SV_MAX_PACK_Q = 12;
    var SV_MAX_LIMIT = 60;

    var QUIZ_TOPICS = [
        { id: "head", name: "ГОЛОВА", hint: "боль · тяжесть · свет" },
        { id: "belly", name: "ЖИВОТ", hint: "боль · тошнота · стул" },
        { id: "sleep", name: "СОН", hint: "заснуть · выспаться" },
        { id: "anxiety", name: "ТРЕВОГА", hint: "напряжение · паника" },
        { id: "fatigue", name: "УСТАЛОСТЬ", hint: "нет сил · разбитость" },
        { id: "other", name: "ДРУГОЕ", hint: "грудь · спина · горло" }
    ];

    /* Топики старого опросника: нужны для чтения старых записей state.exams. */
    var QUIZ_Q = { head: 1, belly: 1, sleep: 1, anxiety: 1, fatigue: 1, other: 1 };

    var SV_TOPIC_SYMS = {
        head: ["headache"],
        belly: ["belly_ache"],
        sleep: ["insomnia"],
        anxiety: ["anxiety"],
        fatigue: ["fatigue"],
        other: ["chest_pain"]
    };

    var QUIZ_ICONS = {
        head: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 19v-2.4c0-.9.5-1.4 1.1-2A6.2 6.2 0 0 0 6 10.2c0 1.7.6 2.8 1.5 3.8.6.7.9 1.1.9 2V19"/><path d="M9.5 19h6"/></svg>',
        belly: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="6.5"/><path d="M9.5 13c0-1.4 1.1-2.5 2.5-2.5s2.5 1.1 2.5 2.5"/><path d="M12 6.5V4"/></svg>',
        sleep: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 14.5A6.5 6.5 0 0 1 9.5 7c0-.6.1-1.2.2-1.7A7.5 7.5 0 1 0 19 14.3c-.7.2-1.4.2-2 .2z"/></svg>',
        anxiety: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h3l2-5 3 10 2.5-7 2 4H21"/></svg>',
        fatigue: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="15" height="8" rx="2"/><path d="M21 11v2"/><path d="M6 12h4"/></svg>',
        other: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M12 9v6M9 12h6"/></svg>'
    };

    /* Базовые вопросы: длительность, начало, температура, сила 1–10, динамика за сутки. */
    var SV_BASE = [
        { id: "dur", q: "Как давно это началось?", o: [["h", "Несколько часов"], ["d", "1–3 дня"], ["w", "Больше недели"], ["m", "Месяц и дольше"], ["y", "Больше года"]] },
        { id: "onset", q: "Как всё началось?", o: [["sudden", "Внезапно, за минуты"], ["gradual", "Постепенно, за дни"], ["unknown", "Не заметил(а)"]] },
        { id: "temp", q: "Температура сейчас?", o: [["no", "Нормальная (36–37)"], ["low", "Ниже 36"], ["sub", "37–38"], ["high", "38–39"], ["veryhigh", "Выше 39"], ["unknown", "Не мерил(а)"]] },
        { id: "intensity", scale: true, q: "Насколько сильно беспокоит по шкале от 1 до 10?", o: [["1", "1"], ["2", "2"], ["3", "3"], ["4", "4"], ["5", "5"], ["6", "6"], ["7", "7"], ["8", "8"], ["9", "9"], ["10", "10"]] },
        { id: "trend", q: "По сравнению со вчерашним днём?", o: [["new", "Впервые сегодня"], ["better", "Стало лучше"], ["same", "Так же"], ["worse", "Стало хуже"]] }
    ];

    /* Уточняющие вопросы по системам. Включаются, если выбраны симптомы группы. */
    var SV_PACKS = [
        { g: "neuro", qs: [
            { id: "neuro_sign", q: "Есть ли слабость, онемение, двоение или нарушение речи?", o: [["none", "Нет, ничего такого"], ["numb", "Онемение"], ["weak", "Слабость в руке или ноге"], ["double", "Двоится в глазах"], ["speech", "Нарушена речь"], ["faint", "Была потеря сознания"], ["seizure", "Был приступ с судорогами"]] },
            { id: "neuro_balance", q: "Шатает при ходьбе?", o: [["no", "Нет"], ["yes", "Да, шатает"]] }
        ] },
        { g: "cardio", qs: [
            { id: "card_chest", q: "Что в груди?", o: [["no", "Ничего, только другие симптомы"], ["press", "Давит, сжимает"], ["radiate", "Отдаёт в руку или челюсть"], ["sharp", "Колет при вдохе или движении"], ["burn", "Жжёт"]] },
            { id: "card_pulse", q: "Пульс?", o: [["normal", "Ровный, обычный"], ["fast", "Частый"], ["irregular", "Перебоями"], ["slow", "Реже 50"]] },
            { id: "card_bp", q: "Давление?", o: [["normal", "Обычное"], ["high", "Выше 140/90"], ["low", "Ниже 100/60"], ["unknown", "Не измерял(а)"]] },
            { id: "card_legs", q: "Ноги отекали или болели за последние дни?", o: [["no", "Нет"], ["both", "Обе, к вечеру"], ["one", "Одна нога опухла и болит"]] }
        ] },
        { g: "resp", qs: [
            { id: "resp_cough", q: "Какой кашель?", o: [["no", "Кашля нет"], ["dry", "Сухой"], ["wet", "С мокротой"], ["blood", "С кровью"]] },
            { id: "resp_breath", q: "Есть ли одышка или свист в груди?", o: [["no", "Нет"], ["load", "Только при нагрузке"], ["rest", "В покое"], ["wheeze", "Свист на выдохе"]] },
            { id: "resp_throat", q: "Как глотается?", o: [["no", "Нормально"], ["swallow", "Больно глотать"], ["bad", "Трудно глотать даже слюну"], ["plaque", "Больно глотать и есть налёт"]] },
            { id: "resp_nose", q: "Что с носом?", o: [["no", "Всё обычно"], ["runny", "Насморк"], ["stuffed", "Не дышит нос"], ["green", "Зелёные выделения"], ["bleed", "Кровь из носа"]] }
        ] },
        { g: "gi", qs: [
            { id: "gi_where", q: "Где болит сильнее всего?", o: [["upper", "Сверху, под рёбрами"], ["navel", "Вокруг пупка"], ["lowright", "Справа внизу"], ["lowleft", "Слева внизу"], ["all", "По всему животу"]] },
            { id: "gi_char", q: "Как болит?", o: [["ache", "Ноет"], ["colic", "Схватками, отпускает"], ["sharp", "Режет, остро"], ["burn", "Жжёт под ложечкой"]] },
            { id: "gi_stool", q: "Стул изменился?", o: [["normal", "Нет, как обычно"], ["loose", "Жидкий"], ["constip", "Запор"], ["blood", "Кровь"], ["black", "Чёрный цвет"]] },
            { id: "gi_food", q: "Связано с едой?", o: [["after", "После еды"], ["empty", "Натощак"], ["fatty", "После жирного"], ["no", "Не связано"]] },
            { id: "gi_vomit", q: "Рвота?", o: [["no", "Нет"], ["yes", "Была"], ["blood", "С кровью"]] },
            { id: "gi_jaundice", q: "Кожа или глаза пожелтели?", o: [["no", "Нет"], ["yes", "Да, желтизна"]] }
        ] },
        { g: "head", qs: [
            { id: "head_char", q: "Какая это боль?", o: [["press", "Давит, сжимает обручем"], ["throb", "Пульсирует, чаще с одной стороны"], ["thunder", "Резкая, как удар, самая сильная в жизни"], ["dull", "Тупая и постоянная"]] },
            { id: "head_where", q: "Где болит сильнее всего?", o: [["forehead", "Лоб и глаза"], ["temple", "Виски"], ["back", "Затылок и шея"], ["all", "Вся голова"]] },
            { id: "head_worse", q: "Что усиливает боль?", o: [["light", "Свет, шум, экран"], ["move", "Наклон, кашель, движение"], ["stress", "Стресс и недосып"], ["none", "Ничего, сама по себе"]] },
            { id: "head_neck", q: "Получается наклонить голову к груди?", o: [["yes", "Да, свободно"], ["stiff", "Трудно, шея жёсткая"], ["unknown", "Не проверял(а)"]] },
            { id: "head_nausea", q: "Тошнит?", o: [["no", "Нет"], ["yes", "Тошнит"], ["vomit", "Была рвота"], ["light", "Тошнит и режет свет"]] }
        ] },
        { g: "uro", qs: [
            { id: "uro_urine", q: "С мочеиспусканием что-то изменилось?", o: [["normal", "Всё как обычно"], ["pain", "Боль или жжение"], ["freq", "Часто и малыми порциями"], ["blood", "Есть кровь"], ["cloudy", "Мутная или с запахом"]] },
            { id: "uro_flank", q: "Болит бок или поясница?", o: [["no", "Нет"], ["yes", "Ноет"], ["colic", "Резкими волнами"]] },
            { id: "uro_stream", q: "Струя и ночные подъёмы?", o: [["normal", "Всё обычно"], ["weak", "Слабая струя"], ["night", "Ночью встаю в туалет"]] }
        ] },
        { g: "skel", qs: [
            { id: "skel_where", q: "Где болит сильнее всего?", o: [["back", "Спина, поясница"], ["neck", "Шея"], ["joint", "Сустав (колено, плечо, тазобедренный)"], ["other", "Другое место"]] },
            { id: "skel_char", q: "Как ощущается?", o: [["ache", "Ноет"], ["sharp", "Остро, простреливает"], ["stiff", "Скованность, не разогнуться"], ["swell", "Опухло и горячее"]] },
            { id: "skel_numb", q: "Есть онемение или слабость в руке или ноге?", o: [["no", "Нет"], ["yes", "Да, онемение или слабость"]] },
            { id: "skel_injury", q: "Была травма или падение?", o: [["no", "Нет"], ["yes", "Да, была"]] }
        ] },
        { g: "skin", qs: [
            { id: "skin_kind", q: "Что с кожей?", o: [["rash", "Сыпь или пятна"], ["itch", "Сильный зуд"], ["dry", "Сухость, шелушение"], ["wound", "Рана или воспаление"], ["mole", "Родинка"]] },
            { id: "skin_where", q: "Где сыпь или изменение?", o: [["face", "Лицо"], ["body", "Туловище"], ["folds", "Складки кожи"], ["limbs", "Руки или ноги"]] },
            { id: "skin_fast", q: "Быстро растёт или есть температура?", o: [["no", "Нет"], ["yes", "Растёт быстро"], ["fever", "Есть температура"]] }
        ] },
        { g: "allergy", qs: [
            { id: "al_trigger", q: "На что похожа реакция?", o: [["spring", "Пыльца, сезон"], ["dust", "Пыль, животные"], ["food", "Еда"], ["meds", "Лекарства"], ["unknown", "Не понял(а)"]] },
            { id: "al_swell", q: "Опухали лицо, губы, язык или горло?", o: [["no", "Нет"], ["lips", "Губы или лицо"], ["tongue", "Язык"], ["throat", "Горло, трудно дышать"]] },
            { id: "al_eyes", q: "Глаза?", o: [["no", "Обычные"], ["itch", "Зудят и слезятся"], ["swell", "Опухли веки"]] }
        ] },
        { g: "eye", qs: [
            { id: "ey_kind", q: "Что с глазами?", o: [["dry", "Сухость, песок"], ["itch", "Зуд"], ["pain", "Боль, режет свет"], ["floaters", "Мушки"], ["flash", "Вспышки"], ["blur", "Размыто, плохо вижу"]] },
            { id: "ey_red", q: "Глаз красный?", o: [["no", "Нет"], ["yes", "Да, красный"]] }
        ] },
        { g: "ent", qs: [
            { id: "ent_ear", q: "Что с ухом?", o: [["no", "Всё обычно"], ["pain", "Болит"], ["discharge", "Течёт или гной"], ["hearing", "Плохо слышу, заложено"]] },
            { id: "ent_throat", q: "Что с горлом?", o: [["no", "Всё обычно"], ["tickle", "Першит"], ["dry", "Сухость"], ["plaque", "Налёт на горле"]] },
            { id: "ent_sinus", q: "Пазухи?", o: [["no", "Не беспокоят"], ["press", "Давят, болят"], ["purulent", "Зелёные выделения и температура"]] }
        ] },
        { g: "endo", qs: [
            { id: "endo_kind", q: "Что изменилось за последнее время?", o: [["weight", "Вес и аппетит"], ["neck", "Шея, узел"], ["hunger", "Приступы голода и дрожь"], ["heat", "Жарко, сердцебиение"], ["cold", "Холодно, вялость"], ["sugar", "Сахар в крови"]] },
            { id: "endo_meds", q: "Принимаете гормоны или сахароснижающие?", o: [["no", "Нет"], ["yes", "Да"]] }
        ] },
        { g: "repro", qs: [
            { id: "rep_kind", q: "Что беспокоит?", o: [["period", "Месячные"], ["vag", "Выделения или зуд"], ["male", "Мужское здоровье"], ["preg", "Возможная беременность"], ["climax", "Климакс"], ["breast", "Грудь"]] },
            { id: "rep_preg", q: "Может быть беременность?", o: [["no", "Нет"], ["maybe", "Возможно"], ["yes", "Да, тест положительный"]] },
            { id: "rep_discharge", q: "Выделения?", o: [["no", "Обычные"], ["itch", "Зуд"], ["odor", "С запахом"], ["blood", "С кровью"]] }
        ] },
        { g: "blood", qs: [
            { id: "bl_kind", q: "Что заметили?", o: [["lymph", "Лимфоузлы"], ["bruise", "Синяки"], ["pale", "Бледность, слабость"], ["clot", "Одна нога опухла"], ["sweats", "Ночная потливость"]] },
            { id: "bl_clot", q: "Боль в ноге с отёком?", o: [["no", "Нет"], ["yes", "Да, нога опухла и болит"]] }
        ] },
        { g: "infect", qs: [
            { id: "in_kind", q: "С чем может быть связано?", o: [["fever", "Температура без других причин"], ["contact", "Контакт с больным"], ["wound", "Рана"], ["travel", "Поездка"], ["tick", "Укус клеща"]] },
            { id: "in_ab", q: "Принимали антибиотики за последние 2 месяца?", o: [["no", "Нет"], ["yes", "Да"]] }
        ] },
        { g: "energy", qs: [
            { id: "en_sleep", q: "Сколько часов сна выходит?", o: [["7plus", "7–9 часов"], ["5to7", "5–7 часов"], ["lt5", "Меньше 5"], ["irregular", "По-разному"]] },
            { id: "en_weight", q: "Вес изменился без усилий?", o: [["same", "Нет"], ["lost", "Потерял(а)"], ["gained", "Набрал(а)"], ["unknown", "Не следил(а)"]] },
            { id: "en_mood", q: "Настроение?", o: [["ok", "Обычное"], ["low", "Подавленность"], ["anxious", "Тревога"], ["noforce", "Ничего не хочется"]] },
            { id: "en_thirst", q: "Сильная жажда?", o: [["no", "Нет"], ["yes", "Да, пью много"]] },
            { id: "en_meal", q: "Как с едой?", o: [["regular", "Ем регулярно"], ["irregular", "Как получится"], ["skip", "Часто пропускаю приёмы"]] }
        ] },
        { g: "sleep", qs: [
            { id: "sl_kind", q: "Что со сном?", o: [["fall", "Долго не могу заснуть"], ["wake", "Часто просыпаюсь"], ["early", "Просыпаюсь слишком рано"], ["tired", "Сплю, но не высыпаюсь"]] },
            { id: "sl_hours", q: "Сколько часов сна выходит?", o: [["7plus", "7 и больше"], ["5to7", "5–7"], ["lt5", "Меньше 5"], ["irregular", "По-разному"]] },
            { id: "sl_snore", q: "Храп или остановки дыхания?", o: [["no", "Нет"], ["yes", "Храплю"], ["stop", "Замечали остановки дыхания"]] },
            { id: "sl_day", q: "Как днём?", o: [["ok", "Бодро"], ["sleepy", "Сонливость"], ["nap", "Засыпаю днём"], ["broken", "Разбитость и туман"]] }
        ] },
        { g: "mood", qs: [
            { id: "mo_interest", q: "Раньше радовало то же, что и сейчас?", o: [["yes", "Да, интерес сохраняется"], ["no", "Нет, ничего не радует"]] },
            { id: "mo_self", q: "Бывают мысли навредить себе?", o: [["no", "Нет"], ["past", "Бывало раньше"], ["now", "Есть сейчас"]] },
            { id: "mo_energy", q: "Силы есть?", o: [["ok", "В целом есть"], ["noforce", "Нет сил ни на что"], ["all", "Силы есть, но настроение плохое"]] },
            { id: "mo_morning", q: "Утром тяжелее, чем вечером?", o: [["no", "Нет"], ["yes", "Да, утром хуже"]] }
        ] },
        { g: "anx", qs: [
            { id: "an_freq", q: "Как часто тревога?", o: [["episodes", "Отдельными эпизодами"], ["daily", "Почти каждый день"], ["constant", "Почти постоянно"], ["attacks", "Приступами с сердцебиением"]] },
            { id: "an_body", q: "Что происходит с телом?", o: [["heart", "Сердцебиение"], ["breath", "Не хватает воздуха"], ["muscle", "Напряжение в мышцах"], ["none", "Ничего заметного"]] },
            { id: "an_self", q: "Бывают мысли навредить себе?", o: [["no", "Нет"], ["past", "Бывало раньше"], ["now", "Есть сейчас"]] },
            { id: "an_avoid", q: "Стали избегать мест или людей?", o: [["no", "Нет"], ["yes", "Да, избегаю"]] },
            { id: "an_chest", q: "Бывает боль или давление в груди?", o: [["no", "Нет"], ["press", "Давит, сжимает"], ["radiate", "Отдаёт в руку или челюсть"], ["sharp", "Колет при вдохе"]] }
        ] },
        { g: "emo", qs: [
            { id: "em_kind", q: "Что беспокоит сильнее?", o: [["fog", "Туман, трудно думать"], ["memory", "Провалы в памяти"], ["emotion", "Нет эмоций или резкие перепады"], ["voices", "Слышу голоса"], ["paranoid", "Подозреваю всех"]] },
            { id: "em_self", q: "Бывают мысли навредить себе?", o: [["no", "Нет"], ["past", "Бывало раньше"], ["now", "Есть сейчас"]] }
        ] },
        { g: "eat", qs: [
            { id: "ea_kind", q: "Что с едой?", o: [["binge", "Приступы переедания"], ["restrict", "Ем очень мало"], ["purge", "Вызываю рвоту или слабительное"], ["guilt", "Вина после еды"], ["count", "Считаю калории и вес"]] },
            { id: "ea_freq", q: "Как часто?", o: [["rare", "Редко"], ["weekly", "Раз в неделю"], ["daily", "Почти каждый день"]] },
            { id: "ea_weight", q: "Вес за последние месяцы?", o: [["low", "Сильно ниже нормы"], ["normal", "В пределах нормы"], ["high", "Выше нормы"], ["unknown", "Не знаю"]] }
        ] },
        { g: "dental", qs: [
            { id: "de_kind", q: "Что беспокоит?", o: [["pain", "Боль в зубе"], ["gum", "Десна"], ["ulcer", "Язвочки во рту"], ["breath", "Запах изо рта"]] }
        ] }
    ];

    var SV_QMAP = {};
    (function () {
        var i, j, p;
        for (i = 0; i < SV_BASE.length; i++) SV_QMAP[SV_BASE[i].id] = SV_BASE[i];
        for (i = 0; i < SV_PACKS.length; i++) {
            p = SV_PACKS[i];
            for (j = 0; j < p.qs.length; j++) SV_QMAP[p.qs[j].id] = p.qs[j];
        }
    })();

    function svFindQ(qid) { return SV_QMAP[qid] || null; }

    function svOptOf(qid, v) {
        var q = svFindQ(qid), i;
        if (!q) return null;
        for (i = 0; i < q.o.length; i++) if (q.o[i][0] === v) return q.o[i];
        return null;
    }

    function svOptLabel(qid, v) {
        var o = svOptOf(qid, v);
        return o ? o[1] : "";
    }

    function svSymSet(syms) {
        var S = {}, i, arr = arrOf(syms);
        for (i = 0; i < arr.length; i++) if (SYM_BY_ID[arr[i]]) S[arr[i]] = 1;
        return S;
    }

    function svGroupSet(S) {
        var G = {}, k, s;
        for (k in S) {
            if (!Object.prototype.hasOwnProperty.call(S, k)) continue;
            s = SYM_BY_ID[k];
            if (s) G[s.group] = 1;
        }
        return G;
    }

    /* Ветка вопросов: база + блоки выбранных систем + динамика. */
    function svPath(syms, ans) {
        ans = ans || {};
        var S = svSymSet(syms), G = svGroupSet(S), out = [], i, j, p, q, budget = SV_MAX_PACK_Q;
        function push(q) {
            if (q.when && !q.when(S, ans, G)) return;
            out.push(q);
        }
        push(SV_BASE[0]);
        push(SV_BASE[1]);
        push(SV_BASE[2]);
        for (i = 0; i < SV_PACKS.length; i++) {
            p = SV_PACKS[i];
            if (!G[p.g]) continue;
            for (j = 0; j < p.qs.length; j++) {
                q = p.qs[j];
                if (q.when && !q.when(S, ans, G)) continue;
                if (budget <= 0) break;
                out.push(q);
                budget--;
            }
        }
        push(SV_BASE[3]);
        push(SV_BASE[4]);
        return out;
    }

    function svAnswerWhy(qids, ans) {
        var parts = [], i, q, o;
        for (i = 0; i < qids.length; i++) {
            q = svFindQ(qids[i]);
            o = q ? svOptOf(qids[i], ans[qids[i]]) : null;
            if (o) parts.push("«" + o[1].toLowerCase() + "»");
        }
        return parts.join(" · ");
    }

    function svCondMods(c, ans, S) {
        var delta = 0, reasons = [], mods = c.mods || [], i, m, lab;
        for (i = 0; i < mods.length; i++) {
            m = mods[i];
            if (ans[m[0]] !== m[1]) continue;
            delta += m[2];
            lab = svOptLabel(m[0], m[1]);
            if (lab) reasons.push("«" + lab + "»");
        }
        return { delta: delta, reasons: reasons };
    }

    /* База состояний. sx — вес симптома; mods — уточнение ответов [вопрос, ответ, вес]. */
    var SV_COND = [
        /* --- Дыхание и ЛОР --- */
        { id: "orvi", name: "ОРВИ (простуда)", spec: "Терапевт", grp: "physical", ac: true, inf: true,
          sx: { fever: 2, subfebrile: 2, runny_nose: 3, cough: 2, sore_throat: 2, sneeze: 2, stuffed_nose: 2, weakness: 2, chills: 1, muscle_pain: 1, headache: 1, loss_taste_smell: 2, hoarse: 1, throat_tickle: 1, runny_clear: 1, body_aches: 1 },
          note: "Насморк, горло и кашель вместе чаще всего дают вирусную инфекцию.",
          now: "Питьё, отдых, проветривание. Жаропонижающее — по самочувствию.",
          when: "Температура выше 38,5 держится 3 дня или появляется одышка." },
        { id: "flu", name: "Грипп", spec: "Терапевт", grp: "physical", ac: true, inf: true,
          sx: { fever_high: 4, fever: 3, chills: 2, chills_rigors: 2, muscle_pain: 3, body_aches: 3, headache: 2, cough: 2, weakness: 3, sore_throat: 1, sweat_night: 1 },
          note: "Резкий старт с высокой температурой и ломотой больше похож на грипп.",
          now: "Покой, много питья, термометрия. Не переносить на ногах.",
          when: "Высокая температура больше 3 дней, одышка или спутанность." },
        { id: "covid", name: "COVID-19 или другая вирусная инфекция", spec: "Терапевт", grp: "physical", ac: true, inf: true,
          sx: { fever: 2, cough: 2, loss_taste_smell: 4, dyspnea: 1, sore_throat: 1, weakness: 2, headache: 1, sick_contact: 2, covid_contact: 2 },
          note: "Потеря вкуса и запаха и контакт с больным повышают вероятность.",
          now: "Изолироваться, питьё, тест при возможности.",
          when: "Одышка в покое, сатурация ниже 94% или температура выше 38,5 три дня." },
        { id: "tonsillitis", name: "Ангина (тонзиллит)", spec: "Терапевт · ЛОР", grp: "physical", ac: true, inf: true,
          sx: { sore_throat: 3, swallow_hard: 3, fever_high: 2, fever: 2, throat_plaque: 4, tonsil_swell: 3, chills: 1, lymph_swell: 2, frequent_angina: 1, tonsil_stones: 1 },
          mods: [["resp_throat", "plaque", 3], ["resp_throat", "bad", 2], ["resp_throat", "swallow", 1], ["ent_throat", "plaque", 2]],
          note: "Налёт на миндалинах и сильная боль при глотании — повод показаться врачу.",
          now: "Тёплое питьё, покой, не давить на гнойники. Антибиотик — только по назначению.",
          when: "Трудно глотать слюну, трудно открыть рот или температура выше 38,5 три дня." },
        { id: "laryngitis", name: "Ларингит или фарингит", spec: "Терапевт · ЛОР", grp: "physical", ac: true,
          sx: { hoarse: 3, sore_throat: 2, throat_dry: 2, throat_tickle: 2, cough_dry: 2, throat_plaque: 1, hoarse_long: 2, nasal_voice: 1 },
          note: "Осиплость и першение без высокой температуры — картина раздражения горла.",
          now: "Голосовой покой, увлажнить воздух, тёплое питьё.",
          when: "Осиплость держится больше 2–3 недель или голос пропал полностью." },
        { id: "sinusitis", name: "Синусит", spec: "Терапевт · ЛОР", grp: "physical", ac: true, inf: true,
          sx: { sinus_pain: 3, face_pain: 3, stuffed_nose: 3, head_pressure: 2, runny_green: 3, fever: 2, sinus_pressure_morning: 2, loss_taste_smell: 1, frequent_sinus: 2, nasal_voice: 1 },
          mods: [["head_where", "forehead", 2], ["head_worse", "move", 1], ["ent_sinus", "press", 2], ["ent_sinus", "purulent", 3], ["resp_nose", "green", 2]],
          note: "Давление в пазухах с ухудшением утром и зеленоватыми выделениями.",
          now: "Промывание носа солевым раствором, питьё, не греть гнойный процесс без врача.",
          when: "Боль в лице усиливается, температура выше 38,5 три дня или отёк глаза." },
        { id: "otitis", name: "Отит", spec: "ЛОР", grp: "physical", ac: true, inf: true,
          sx: { ear_pain: 4, ear_pus: 3, ear_hearing_loss: 2, ear_full: 2, fever: 1, ear_pain_radiate: 2, tinnitus: 1, ear_crack: 1 },
          mods: [["ent_ear", "pain", 3], ["ent_ear", "discharge", 3], ["ent_ear", "hearing", 1]],
          note: "Боль в ухе с заложенностью или выделениями — типичный отит.",
          now: "Не заливать в ухо и не греть при гное, обезболивающее по инструкции.",
          when: "Гной из уха, температура выше 38,5 или резкая боль ночью." },
        { id: "bronchitis", name: "Бронхит", spec: "Терапевт", grp: "physical", ac: true, inf: true,
          sx: { cough: 2, cough_wet: 3, sputum_green: 3, cough_long: 2, wheezing: 2, chest_tight: 2, fever: 1, weakness: 1, cough_night: 2, cough_morning: 1 },
          mods: [["resp_cough", "wet", 2], ["resp_cough", "dry", 1], ["resp_breath", "wheeze", 1]],
          note: "Кашель с мокротой и свистящим дыханием — воспаление бронхов.",
          now: "Питьё, увлажнение воздуха, не курить, наблюдать за одышкой.",
          when: "Одышка, кровь в мокроте или температура выше 38,5 больше 3 дней." },
        { id: "pneumonia", name: "Пневмония", spec: "Терапевт · скорая", grp: "physical", ac: true, inf: true, urgent: true,
          sx: { fever_high: 3, fever: 2, cough: 2, cough_wet: 2, dyspnea: 3, dyspnea_rest: 2, chest_pain: 2, chest_pain_breath: 2, sputum_green: 2, weakness: 2, chills: 1, blood_spit: 1 },
          mods: [["resp_breath", "rest", 3], ["resp_breath", "load", 1], ["resp_cough", "wet", 1], ["onset", "sudden", 1]],
          note: "Высокая температура с кашлем и одышкой — врач должен послушать лёгкие.",
          now: "Не заниматься самолечением антибиотиками. При одышке — вызвать врача.",
          when: "Одышка в покое, боль в груди при дыхании, спутанность — скорая." },
        { id: "asthma", name: "Бронхиальная астма или обострение", spec: "Пульмонолог · терапевт", grp: "physical",
          sx: { wheezing: 4, dyspnea: 2, chest_tight: 2, cough_dry: 2, cough_night: 2, allergy_asthma: 3, allergy_dust: 1, breathe_cold: 1 },
          mods: [["resp_breath", "wheeze", 3], ["resp_cough", "dry", 1]],
          note: "Свист на выдохе, ночной кашель и связь с аллергеном или холодом.",
          now: "Ингалятор — если уже назначен. Убрать аллерген, не оставаться одному при приступе.",
          when: "Свист не проходит после ингалятора, трудно говорить — скорая." },
        { id: "copd", name: "ХОБЛ или хронический бронхит", spec: "Пульмонолог", grp: "physical", ch: true,
          sx: { cough_long: 3, cough_wet: 2, cough_morning: 2, sputum_green: 1, dyspnea: 2, breathe_cold: 2, wheezing: 1, cough_night: 1, sleep_shift: 1 },
          mods: [["resp_cough", "wet", 1], ["resp_breath", "load", 1]],
          note: "Длительный кашель по утрам и одышка при нагрузке — повод проверить дыхание.",
          now: "Отказ от курения, прогулки в умеренном темпе, контроль одышки.",
          when: "Одышка усиливается или появляется кровь в мокроте." },
        { id: "allergy_rhinitis", name: "Аллергический ринит", spec: "Аллерголог · терапевт", grp: "physical",
          sx: { sneeze: 3, sneeze_fit: 2, runny_nose: 2, runny_clear: 2, stuffed_nose: 2, allergy_nose: 3, allergy_spring: 2, allergy_dust: 2, eye_itch: 2, eye_swell: 1, allergy_eye: 2, itching: 1, nose_one_side: 1 },
          mods: [["al_trigger", "spring", 2], ["al_trigger", "dust", 2], ["al_eyes", "itch", 1]],
          note: "Чихание, прозрачный насморк и зуд глаз без температуры больше похожи на аллергию.",
          now: "Смывать аллерген с лица и носа, проветривать, антигистаминное — по инструкции.",
          when: "Насморк мешает спать больше 2 недель или появляется свист в груди." },
        { id: "urticaria", name: "Крапивница или аллергическая реакция", spec: "Терапевт · аллерголог", grp: "physical", ac: true,
          sx: { hives: 4, hives_acute: 3, urticaria: 3, itching: 2, allergy_food: 2, allergy_meds: 2, allergy_insect: 2, rash: 2, allergy_sweat: 1, rash_contact: 2 },
          mods: [["al_trigger", "food", 1], ["al_trigger", "meds", 1], ["skin_fast", "fever", 2]],
          note: "Волдыри и зуд после контакта — реакция кожи на аллерген.",
          now: "Убрать возможный аллерген, прохладный душ, не чесать.",
          when: "Сыпь растёт, отёк лица, губ или горла — скорая." },
        { id: "anaphylaxis", name: "Анафилаксия или отёк Квинке", spec: "Скорая", grp: "physical", ac: true, urgent: true,
          sx: { allergy_swell_lip: 3, allergy_swell_tongue: 4, allergy_swell_throat: 4, face_swelling: 3, dyspnea: 2, wheezing: 2, urticaria: 2, hives_acute: 2, allergy_insect: 1 },
          mods: [["al_swell", "lips", 2], ["al_swell", "tongue", 4], ["al_swell", "throat", 4]],
          note: "Отёк лица, языка или горла может быстро перекрыть дыхание.",
          now: "Вызвать 112 немедленно. Если есть адреналин в автоинъекторе — использовать по инструкции.",
          when: "Сейчас." },
        { id: "allergy_conj", name: "Аллергический конъюнктивит", spec: "Офтальмолог · аллерголог", grp: "physical",
          sx: { eye_itch: 4, eye_red: 2, eye_swell: 2, allergy_eye: 3, eye_dry: 1, allergy_spring: 1, allergy_dust: 1, runny_nose: 1 },
          mods: [["ey_kind", "itch", 2], ["al_eyes", "itch", 1]],
          note: "Зуд обоих глаз с сезонностью или пылью — аллергическая реакция.",
          now: "Не тереть глаза, холодный компресс, антигистаминное по инструкции.",
          when: "Боль в глазу, снижение зрения или гнойное отделяемое." },
        { id: "conjunctivitis", name: "Конъюнктивит (инфекция глаза)", spec: "Офтальмолог · терапевт", grp: "physical", ac: true, inf: true,
          sx: { eye_red: 4, eye_discharge: 3, eye_sand: 2, eye_red_pain: 1, eye_itch: 1, fever: 1 },
          mods: [["ey_red", "yes", 2], ["ey_kind", "pain", 1]],
          note: "Покраснение и гнойное отделяемое чаще инфекционного происхождения.",
          now: "Не тереть глаза, отдельную салфетку, тёплые компрессы.",
          when: "Боль и светобоязнь, ухудшение зрения или отёк века." },
        { id: "dry_eye", name: "Синдром сухого глаза", spec: "Офтальмолог", grp: "physical",
          sx: { eye_dry: 4, eye_sand: 2, eye_itch: 1, vision_blur: 1, eye_pressure: 1 },
          mods: [["ey_kind", "dry", 2]],
          note: "Сухость и «песок» при работе за экраном — типичная картина.",
          now: "Перерывы от экрана, увлажняющие капли без консервантов, моргать чаще.",
          when: "Сухость не проходит неделю или появляется боль." },
        { id: "glaucoma", name: "Глаукома (давление в глазах)", spec: "Офтальмолог", grp: "physical",
          sx: { eye_pressure: 3, eye_floaters: 1, eye_flash: 1, vision_blur: 2, eye_tunnel: 2, headache: 1, eye_night: 1 },
          mods: [["ey_kind", "floaters", 1], ["ey_kind", "flash", 1]],
          note: "Давление на глаза и туннельное зрение — повод измерить внутриглазное давление.",
          now: "Не принимать решения за рулём, измерить давление и зрение.",
          when: "Резкая боль в глазу, радуги, тошнота — скорая." },
        { id: "retina", name: "Отслойка сетчатки (срочно)", spec: "Офтальмолог · скорая", grp: "physical", urgent: true,
          sx: { eye_flash: 4, eye_floaters: 3, eye_tunnel: 2, vision_blur: 1 },
          mods: [["ey_kind", "flash", 3], ["ey_kind", "floaters", 1]],
          note: "Вспышки и резкое нарастание мушек — угроза зрению.",
          now: "Не тереть глаз, не ждать. Ехать в офтальмологическое отделение сейчас.",
          when: "Сейчас." },
        { id: "cataract", name: "Катаракта", spec: "Офтальмолог", grp: "physical", ch: true,
          sx: { eye_night: 3, vision_blur: 2, eye_floaters: 1 },
          mods: [["ey_kind", "blur", 1]],
          note: "Постепенное снижение зрения и плохая видимость в темноте.",
          now: "Проверить остроту зрения и сходить к офтальмологу.",
          when: "Зрение мешает быту или ухудшилось за месяц." },
        { id: "blepharitis", name: "Ячмень или блефарит", spec: "Офтальмолог", grp: "physical", ac: true,
          sx: { eye_lid_bump: 4, eye_swell: 2, eye_red: 1, eye_itch: 1 },
          note: "Бугорок на веке — обычно воспаление железки.",
          now: "Не выдавливать, тёплый сухой компресс, гигиена век.",
          when: "Отёк распространяется на щёку или температура — к врачу." }
    ];

    /* Дополняем базу состояний: желудок, сердце, почки, нервы, психика, кожа, гормоны. */
    SV_COND = SV_COND.concat([
        /* --- ЖЖТ --- */
        { id: "gerd", name: "ГЭРБ (рефлюкс)", spec: "Гастроэнтеролог", grp: "physical", ch: true,
          sx: { heartburn: 4, sour_taste: 3, belching: 2, belly_upper: 2, cough_dry: 1, hoarse: 1, swallow_lump: 1, sleep_heartburn: 2 },
          mods: [["gi_char", "burn", 3], ["gi_food", "after", 1], ["gi_food", "fatty", 2]],
          note: "Жжение за грудиной и кислый привкус после еды — типичный рефлюкс.",
          now: "Дробно, без жирного и острого. Не ложиться 2–3 часа после еды.",
          when: "Боль повторяется больше недели, мешает есть или появляется кровь." },
        { id: "gastritis", name: "Гастрит", spec: "Гастроэнтеролог", grp: "physical", ch: true,
          sx: { belly_upper: 3, heartburn: 2, belly_on_empty: 3, nausea: 2, belching: 2, appetite_lost: 1, bloating: 1 },
          mods: [["gi_food", "empty", 2], ["gi_char", "burn", 1]],
          note: "Боль под ложечкой натощак и жжение — картина раздражения слизистой.",
          now: "Щадящее питание, исключить алкоголь и обезболивающие без врача.",
          when: "Боль не проходит неделю, тошнит после еды или есть кровь в стуле." },
        { id: "ulcer", name: "Язвенная болезнь", spec: "Гастроэнтеролог", grp: "physical", ch: true,
          sx: { belly_upper: 3, belly_on_empty: 3, heartburn: 2, nausea: 2, vomit_blood: 2, black_stool: 3, belly_after_food: 1, appetite_lost: 1 },
          mods: [["gi_food", "empty", 2], ["gi_char", "burn", 1]],
          note: "Голодные боли и ночные пробуждения от боли — повод проверить желудок.",
          now: "Не терпеть боль, не есть раздражающее, записаться к гастроэнтерологу.",
          when: "Чёрный стул, кровь в рвоте или резкая слабость — скорая." },
        { id: "food_poison", name: "Пищевое отравление или кишечная инфекция", spec: "Терапевт", grp: "physical", ac: true, inf: true,
          sx: { nausea: 3, vomit: 3, vomit_repeat: 2, diarrhea: 3, diarrhea_water: 3, belly_cramps: 2, belly_ache: 2, fever: 2, subfebrile: 2, food_bad: 3, chills: 1, weakness: 1, gas: 1 },
          mods: [["gi_vomit", "yes", 2], ["gi_stool", "loose", 2]],
          note: "Тошнота, рвота и жидкий стул после еды складываются в кишечную инфекцию.",
          now: "Вода с электролитами малыми порциями, покой, лёгкая еда.",
          when: "Не удерживается вода, температура выше 38,5 или кровь в стуле." },
        { id: "appendicitis", name: "Аппендицит (проверить хирургу)", spec: "Хирург · скорая", grp: "physical", ac: true, urgent: true,
          sx: { belly_right_low: 4, belly_right: 3, belly_ache: 1, nausea: 2, vomit: 2, fever: 1, appetite_lost: 2, belly_after_food: 1 },
          mods: [["gi_where", "lowright", 4], ["gi_char", "sharp", 1]],
          note: "Боль справа внизу с температурой требует исключить аппендицит.",
          now: "Не есть, не пить, не греть живот. Не ехать за рулём — вызвать скорую.",
          when: "Сейчас." },
        { id: "cholecystitis", name: "Желчная колика или холецистит", spec: "Хирург · гастроэнтеролог", grp: "physical", ac: true,
          sx: { belly_right: 4, belly_upper: 3, nausea: 2, vomit: 2, belly_after_food: 2, jaundice: 2, fever: 1, dark_tea_urine: 1 },
          mods: [["gi_food", "fatty", 2], ["gi_where", "upper", 1], ["gi_jaundice", "yes", 2]],
          note: "Боль под правым ребром после жирного с тошнотой — типичная желчная колика.",
          now: "Не есть жирное, не греть. Обезболивающее — по инструкции.",
          when: "Боль держится больше 2 часов, температура или желтизна — скорая." },
        { id: "pancreatitis", name: "Панкреатит", spec: "Хирург · скорая", grp: "physical", ac: true, urgent: true,
          sx: { belly_upper: 4, belly_ache: 3, nausea: 3, vomit: 2, belly_after_food: 2, fever: 1, belly_cramps: 1, appetite_lost: 1 },
          mods: [["gi_where", "upper", 2], ["gi_food", "fatty", 2], ["gi_char", "sharp", 1], ["gi_vomit", "yes", 1]],
          note: "Сильная опоясывающая боль под ложечкой с рвотой — повод для скорой.",
          now: "Не есть и не пить, не греть живот. Вызвать скорую.",
          when: "Сейчас." },
        { id: "ibs", name: "Синдром раздражённого кишечника", spec: "Гастроэнтеролог", grp: "physical", ch: true,
          sx: { bloating: 3, belly_ache: 2, belly_cramps: 2, diarrhea: 2, constipation: 2, gas: 2, stool_mucus: 2, belly_after_food: 1, appetite_early: 1 },
          mods: [["gi_stool", "loose", 1], ["gi_stool", "constip", 1], ["gi_char", "colic", 1]],
          note: "Спазмы, вздутие и чередование стула без крови — функциональная картина.",
          now: "Регулярное питание, меньше газа и сахара, наблюдать за дневником еды.",
          when: "Появилась кровь, потеря веса или ночные боли." },
        { id: "colitis", name: "Колит или воспаление кишечника", spec: "Гастроэнтеролог", grp: "physical", ch: true,
          sx: { diarrhea: 2, blood_stool: 3, stool_mucus: 2, belly_cramps: 2, diarrhea_long: 2, weight_loss: 1, fever: 1, belly_ache: 1 },
          mods: [["gi_stool", "blood", 3], ["gi_char", "colic", 1]],
          note: "Кровь и слизь в стуле с болями требуют обследования кишечника.",
          now: "Не принимать антибиотики самим, записать частоту стула.",
          when: "Кровь в стуле, температура или потеря веса — к врачу срочно." },
        { id: "constipation", name: "Запор или геморрой", spec: "Терапевт · проктолог", grp: "physical", ch: true,
          sx: { constipation: 3, constipation_long: 3, hemorrhoid: 3, blood_stool: 1, anal_itch: 1, belly_ache: 1, bloating: 1, gas: 1 },
          mods: [["gi_stool", "constip", 3]],
          note: "Запор и кровь в стуле при геморрое — распространённое сочетание.",
          now: "Вода, клетчатка, движение. Не тужиться подолгу.",
          when: "Кровь в стуле, чёрный стул или запор больше 2 недель." },
        { id: "kidney", name: "Пиелонефрит или инфекция мочевых путей", spec: "Терапевт · уролог", grp: "physical", ac: true, inf: true,
          sx: { pain_urine: 3, freq_urine: 2, flank_pain: 3, urine_cloudy: 2, urine_smell: 2, blood_urine: 1, fever: 2, chills: 1, flank_colic: 1, urge: 2 },
          mods: [["uro_flank", "yes", 3], ["uro_flank", "colic", 2], ["uro_urine", "pain", 2], ["uro_urine", "cloudy", 1]],
          note: "Боль в боку с температурой и мочевыми симптомами — повод проверить почки.",
          now: "Питьё, не терпеть, записать цвет мочи.",
          when: "Температура выше 38,5, кровь в моче или не проходит боль — к врачу сегодня." },
        { id: "cystitis", name: "Цистит", spec: "Терапевт · уролог", grp: "physical", ac: true, inf: true,
          sx: { pain_urine: 3, freq_urine: 3, urge: 3, urine_cloudy: 2, blood_urine: 2, urine_smell: 2, nocturia: 1, belly_low: 1 },
          mods: [["uro_urine", "pain", 2], ["uro_urine", "freq", 2], ["uro_urine", "cloudy", 1]],
          note: "Боль и жжение при мочеиспускании с частыми позывами — типичный цистит.",
          now: "Питьё, не терпеть, не сидеть на холодном. Антибиотик — по назначению врача.",
          when: "Температура, боль в боку или кровь в моче — к врачу сегодня." },
        { id: "urolithiasis", name: "Мочекаменная болезнь (камень)", spec: "Уролог · скорая", grp: "physical", ac: true,
          sx: { flank_colic: 4, flank_pain: 3, blood_urine: 2, nausea: 1, vomit: 1, freq_urine: 1 },
          mods: [["uro_flank", "colic", 4]],
          note: "Резкая боль в боку волнами с тошнотой — типичная почечная колика.",
          now: "Не терпеть, пить понемногу, обезболивающее по инструкции.",
          when: "Боль не проходит, температура или нет мочи — скорая." },
        { id: "prostatitis", name: "Простатит или проблемы простаты", spec: "Уролог", grp: "physical", ch: true,
          sx: { stream_weak: 3, nocturia: 2, urge: 2, urine_after_pee: 2, pain_urine: 1, belly_low: 1, low_libido: 1 },
          mods: [["uro_stream", "weak", 3], ["uro_stream", "night", 1]],
          note: "Слабая струя и ночные подъёмы — повод проверить простату.",
          now: "Не терпеть, вести дневник мочеиспусканий.",
          when: "Нет мочи, температура или кровь в моче — срочно." },
        /* --- Сердце и сосуды --- */
        { id: "heart_attack", name: "Инфаркт миокарда (скорая)", spec: "Скорая · кардиолог", grp: "physical", ac: true, urgent: true,
          sx: { chest_pain: 4, chest_pressure: 4, chest_pain_left: 3, cold_sweat: 2, dyspnea: 2, nausea: 1, chest_burn: 1, chest_discomfort: 2, faint: 1 },
          mods: [["card_chest", "press", 4], ["card_chest", "radiate", 4], ["card_chest", "burn", 1], ["card_pulse", "fast", 1], ["onset", "sudden", 1]],
          note: "Давление в груди с отдачей в руку или челюсть проверяют как сердечный приступ.",
          now: "Не ждать и не ехать за рулём. Вызвать скорую, открыть дверь.",
          when: "Сейчас." },
        { id: "angina_heart", name: "Стенокардия", spec: "Кардиолог", grp: "physical", ch: true, urgent: true,
          sx: { chest_pain: 3, chest_pressure: 3, chest_pain_left: 2, dyspnea: 1, faint_exertion: 1, chest_discomfort: 1 },
          mods: [["card_chest", "press", 3], ["card_chest", "radiate", 2], ["card_chest", "burn", 1]],
          note: "Приступы давления в груди при нагрузке, проходящие в покое.",
          now: "Остановиться, сесть, принять назначенное средство. Новый приступ — скорая.",
          when: "Приступ в покое длится больше 5 минут или не снимается — скорая." },
        { id: "arrhythmia", name: "Аритмия или тахикардия", spec: "Кардиолог", grp: "physical",
          sx: { palpitations: 3, pulse_irregular: 4, fast_pulse: 2, heart_racing_rest: 2, pulse_slow: 1, dizziness: 1, chest_discomfort: 1 },
          mods: [["card_pulse", "irregular", 4], ["card_pulse", "fast", 2], ["card_pulse", "slow", 1]],
          note: "Перебои и сердцебиение в покое — повод сделать ЭКГ.",
          now: "Не пить кофе и энергетики, записать пульс и время приступа.",
          when: "Обморок, боль в груди или приступ не проходит — скорая." },
        { id: "hypertension", name: "Повышенное давление (гипертония)", spec: "Терапевт · кардиолог", grp: "physical", ch: true,
          sx: { bp_high: 4, headache: 1, head_pressure: 1, face_flush: 1, tinnitus: 1, blood_pressure_var: 1, eye_floaters: 1, heart_racing_rest: 1 },
          mods: [["card_bp", "high", 4]],
          note: "Давление выше 140/90 с головной болью — повод регулярно измерять его.",
          now: "Покой, измерить давление повторно, меньше соли и кофеина.",
          when: "Давление выше 180/110, боль в груди или неврологические признаки — скорая." },
        { id: "hypotension", name: "Низкое давление или ортостатика", spec: "Терапевт", grp: "physical",
          sx: { bp_low: 4, dizziness: 2, fainting_stand: 3, faint: 2, weakness: 1, faint_exertion: 1 },
          mods: [["card_bp", "low", 4]],
          note: "Темнеет в глазах при вставании, давление ниже 100/60.",
          now: "Вставать медленно, пить воду, не голодать.",
          when: "Была потеря сознания или падения — к врачу." },
        { id: "heart_failure", name: "Сердечная недостаточность (одышка)", spec: "Кардиолог", grp: "physical", ch: true, urgent: true,
          sx: { dyspnea: 2, dyspnea_rest: 3, dyspnea_lying: 4, swollen_legs: 3, leg_edema_evening: 2, fatigue: 1, cough_wet: 1, nocturia: 1 },
          note: "Одышка в покое, невозможность лежать и отёки ног — картина сердечной недостаточности.",
          now: "Полусидя, не ложиться плашмя, вызвать врача.",
          when: "Одышка в покое или клокочущее дыхание — скорая." },
        { id: "thrombosis", name: "Тромбоз вен или ТЭЛА", spec: "Скорая · хирург", grp: "physical", ac: true, urgent: true,
          sx: { blood_clot_leg: 4, blood_clot_chest: 4, swollen_legs: 2, leg_pain_walk: 2, leg_edema_evening: 1, dyspnea: 2, chest_pain_breath: 1, vein_twist: 1 },
          mods: [["card_legs", "one", 4], ["bl_clot", "yes", 4], ["card_legs", "both", 1]],
          note: "Опухшая болезненная нога или внезапная одышка с болью в груди — угроза ТЭЛА.",
          now: "Не массировать ногу, не ходить. Вызвать скорую.",
          when: "Сейчас." },
        { id: "varicose", name: "Варикоз вен ног", spec: "Терапевт · флеболог", grp: "physical", ch: true,
          sx: { vein_twist: 4, leg_edema_evening: 2, swollen_legs: 2, leg_pain_walk: 1, itching: 1, muscle_cramp: 1 },
          note: "Тяжесть, видимые вены и отёк к вечеру — типичный варикоз.",
          now: "Поднять ноги на 15 минут, движение, компрессия при назначении врача.",
          when: "Нога резко опухла и покраснела — срочно к врачу." },
        /* --- Голова и нервы --- */
        { id: "tension_head", name: "Головная боль напряжения", spec: "Невролог · терапевт", grp: "physical",
          sx: { headache: 2, head_pressure: 3, head_stress: 2, neck_pain: 2, head_morning: 1, head_back: 1 },
          mods: [["head_char", "press", 3], ["head_worse", "stress", 2], ["head_worse", "move", 1], ["head_where", "back", 1], ["head_where", "forehead", 1]],
          note: "Сжимающая боль с двух сторон и напряжённая шея — типичная боль напряжения.",
          now: "Сон, вода, разгрузка шеи, обезболивающее — по инструкции.",
          when: "Держится больше 3 дней или возвращается 2 раза в неделю." },
        { id: "migraine", name: "Мигрень", spec: "Невролог", grp: "physical",
          sx: { headache: 2, head_throbbing: 3, head_one_side: 3, light_hurts: 2, sound_hurts: 2, nausea: 2, vomit: 1, aura: 2, head_migraine_hist: 1 },
          mods: [["head_char", "throb", 3], ["head_worse", "light", 2], ["head_nausea", "yes", 2], ["head_nausea", "vomit", 2], ["head_nausea", "light", 2], ["head_where", "temple", 1], ["head_where", "all", 1]],
          note: "Пульсирующая односторонняя боль со светом и тошнотой — рисунок мигрени.",
          now: "Тихая тёмная комната, прохладный компресс, покой.",
          when: "Приступы повторяются, не снимаются обычным средством или появилась новая боль." },
        { id: "cluster", name: "Кластерная головная боль", spec: "Невролог", grp: "physical",
          sx: { headache: 2, head_one_side: 3, eye_red: 2, eye_swell: 1, runny_nose: 1, light_hurts: 1, eye_droop: 1 },
          mods: [["head_char", "throb", 1], ["head_where", "temple", 1]],
          note: "Очень сильная односторонняя боль с красным глазом и слезотечением.",
          now: "Записать время приступов, не терпеть. К неврологу.",
          when: "Первый приступ или боль нестерпима — скорая." },
        { id: "meningitis", name: "Менингит (скорая)", spec: "Скорая · невролог", grp: "physical", ac: true, inf: true, urgent: true,
          sx: { thunder_head: 2, neck_stiff: 4, light_hurts: 2, fever: 2, fever_high: 2, nausea: 2, vomit: 2, confusion: 2, rash_fever: 1, headache: 1 },
          mods: [["head_neck", "stiff", 3], ["head_char", "thunder", 1]],
          note: "Температура с жёсткой шеей и светобоязнью — неотложное состояние.",
          now: "Вызвать скорую немедленно. Не ждать утра.",
          when: "Сейчас." },
        { id: "stroke", name: "Инсульт (скорая)", spec: "Скорая · невролог", grp: "physical", ac: true, urgent: true,
          sx: { face_droop: 4, weak_side: 4, speech_loss: 4, slurred_speech: 3, face_numb: 2, limb_weak_trans: 2, double_vision: 2, balance_loss: 2, confusion: 2, thunder_head: 1, clumsy_hand: 1 },
          mods: [["neuro_sign", "weak", 2], ["neuro_sign", "speech", 2], ["neuro_sign", "double", 1]],
          note: "Перекос лица, слабость в руке или ноге, нарушение речи — счёт на минуты.",
          now: "Запомнить время начала и вызвать 112. Не давать еду и таблетки.",
          when: "Сейчас." },
        { id: "epilepsy", name: "Эпилептический приступ", spec: "Невролог · скорая", grp: "physical", ac: true, urgent: true,
          sx: { seizure: 4, confusion: 1, faint: 1 },
          mods: [["neuro_sign", "seizure", 4]],
          note: "Судорожный приступ требует обследования у невролога.",
          now: "После приступа не вставать резко. Если приступ первый — скорая.",
          when: "Сейчас, если приступ длится больше 5 минут или повторяется." },
        { id: "radiculopathy", name: "Остеохондроз или радикулопатия", spec: "Невролог", grp: "physical", ch: true,
          sx: { back_pain: 3, lumbar_pain: 3, leg_radiate: 3, back_stiff: 2, numb_limb: 2, neck_pain: 2, hand_numb_night: 1, back_pain_night: 1, tingling: 1, leg_numb: 1 },
          mods: [["skel_numb", "yes", 2], ["skel_where", "back", 1]],
          note: "Боль в спине с отдачей в ногу и онемением — нервный корешок.",
          now: "Движение по силам, не лежать сутками, не поднимать тяжёлое.",
          when: "Онемение в области седла, слабость в ноге или нарушение мочеиспускания — скорая." },
        { id: "myositis", name: "Миозит или мышечная боль", spec: "Терапевт", grp: "physical", ac: true,
          sx: { back_pain: 2, muscle_pain: 3, neck_pain: 2, back_pain_cough: 1, injury: 1, muscle_cramp: 1, shoulder_pain: 1 },
          note: "Ноющая боль в мышцах без температуры и неврологических признаков.",
          now: "Покой, тепло, мягкая растяжка. Не перегружать.",
          when: "Боль усиливается 2 дня или появилась слабость." },
        { id: "arthritis", name: "Артрит или артроз суставов", spec: "Ревматолог · терапевт", grp: "physical", ch: true,
          sx: { joint_pain: 3, joint_swell: 3, joint_hot: 2, joint_stiff_morning: 3, knee_pain: 2, hip_pain: 2, shoulder_pain: 2, wrist_pain: 1, joint_crack: 1, stiff_bones: 1 },
          mods: [["skel_char", "stiff", 2], ["skel_char", "swell", 2], ["skel_where", "joint", 1]],
          note: "Утренняя скованность и опухание суставов — повод к ревматологу.",
          now: "Умеренное движение, не переохлаждаться, обезболивающее по инструкции.",
          when: "Сустав горячий и красный, температура или боль мешает ходить." },
        { id: "gout", name: "Подагра", spec: "Ревматолог · терапевт", grp: "physical",
          sx: { big_toe: 4, joint_hot: 3, joint_swell: 2, joint_pain: 2, foot_pain: 1 },
          mods: [["skel_char", "swell", 1], ["skel_char", "sharp", 1]],
          note: "Внезапная острая боль и покраснение большого пальца ноги.",
          now: "Не греть, не массировать, пить воду, обезболивающее по инструкции.",
          when: "Первый приступ, температура или не проходит 3 дня." },
        { id: "osteoporosis", name: "Остеопороз или дефицит витамина D", spec: "Терапевт · эндокринолог", grp: "physical", ch: true,
          sx: { bone_pain: 2, back_pain: 1, muscle_cramp: 2, fatigue: 1, injury: 1, hair_dry: 1, nails_brittle: 1 },
          note: "Боли в костях, судороги и слабость — повод проверить витамин D и кальций.",
          now: "Прогулка на солнце, молочные продукты по переносимости.",
          when: "Перелом от падения с высоты роста или постоянная боль в костях." },
        { id: "anemia", name: "Анемия или дефицит железа", spec: "Терапевт · гематолог", grp: "physical", ch: true,
          sx: { pale_skin: 3, pale_nails: 2, fatigue: 2, weakness: 2, dyspnea: 2, fast_pulse: 2, dizziness: 2, cold_hands: 2, hair_loss: 1, craving_ice: 2, short_breath_stairs: 2, headache: 1 },
          mods: [["en_weight", "lost", 1], ["en_sleep", "lt5", 0]],
          note: "Бледность, слабость и одышка при нагрузке — проверить гемоглобин и железо.",
          now: "Не начинать железо без анализа. Записать эпизоды слабости.",
          when: "Одышка в покое, обморок или сердцебиение — срочно." },
        { id: "hypothyroid", name: "Гипотиреоз (щитовидная железа)", spec: "Эндокринолог", grp: "physical", ch: true,
          sx: { cold_intolerance: 3, cold_hands: 2, weight_gain: 3, fatigue: 2, constipation: 2, hair_dry: 2, hair_loss: 1, dry_skin: 2, low_mood: 1, slow_mind: 1, edema_face_morning: 2, neck_swell: 2, hoarse: 1, muscle_cramp: 1, sleep_restless: 1 },
          mods: [["endo_kind", "cold", 2], ["endo_kind", "weight", 1]],
          note: "Зябкость, набор веса и отёчность лица — типичные признаки низкого гормона.",
          now: "Записать вес и пульс за неделю, записаться к эндокринологу.",
          when: "Изменения веса продолжаются месяц или пульс реже 55." },
        { id: "hyperthyroid", name: "Тиреотоксикоз (повышенный гормон)", spec: "Эндокринолог", grp: "physical", ch: true,
          sx: { heat_intolerance: 3, always_hot: 3, weight_loss: 3, fast_pulse: 2, palpitations: 2, tremor: 2, anxiety: 1, irritability: 1, sweating: 2, diarrhea: 1, neck_swell: 3, eye_bulge: 3, insomnia: 1, hair_thin: 1 },
          mods: [["endo_kind", "heat", 2], ["endo_kind", "neck", 1]],
          note: "Жарко, пульс частый, вес падает — повод проверить гормоны щитовидной железы.",
          now: "Записать пульс и температуру, не пить энергетики.",
          when: "Пульс выше 120 в покое, температура или сильный тремор." },
        { id: "diabetes", name: "Сахарный диабет", spec: "Эндокринолог · терапевт", grp: "physical", ch: true,
          sx: { thirst: 4, freq_urine: 3, weight_loss: 2, glucose_high: 3, fatigue: 2, vision_blur: 1, slow_heal: 2, hunger_attacks: 2, skin_dark_neck: 1, nocturia: 1, acne: 0 },
          mods: [["endo_kind", "sugar", 3], ["endo_kind", "weight", 1]],
          note: "Жажда, частое мочеиспускание и потеря веса — классическая картина.",
          now: "Измерить глюкометром, пить воду без сахара, записаться к врачу.",
          when: "Высокий сахар с тошнотой, запахом ацетона или спутанностью — скорая." },
        { id: "hypoglycemia", name: "Низкий сахар (гипогликемия)", spec: "Терапевт · эндокринолог", grp: "physical", ac: true,
          sx: { sudden_hunger: 2, shaky_hungry: 3, glucose_low: 3, sweating: 2, tremor: 2, dizziness: 1, anxiety: 1, weakness: 1, hunger_attacks: 2 },
          mods: [["endo_kind", "hunger", 3]],
          note: "Дрожь, пот и голод после пропуска еды — признак падения сахара.",
          now: "Съесть что-то сладкое (если не диабет — небольшой перекус), измерить сахар.",
          when: "Спутанность, обморок или не проходит после еды — скорая." },
        { id: "thyroid_nodule", name: "Узел щитовидной железы", spec: "Эндокринолог", grp: "physical",
          sx: { neck_lump: 4, neck_swell: 2, swallow_lump: 1, hoarse: 1, frequent_angina: 0 },
          mods: [["endo_kind", "neck", 2]],
          note: "Уплотнение на передней части шеи требует УЗИ щитовидной железы.",
          now: "Не давить, записаться к эндокринологу на УЗИ.",
          when: "Узел быстро растёт, мешает глотать или дышать — срочно." },
        { id: "dehydration", name: "Обезвоживание", spec: "Терапевт", grp: "physical", ac: true,
          sx: { thirst: 3, dry_skin: 2, dark_urine: 2, weakness: 1, dizziness: 1, headache: 1, constipation: 1, dark_tea_urine: 1 },
          note: "Жажда и тёмная моча после жары, рвоты или малого питья.",
          now: "Пить воду малыми порциями, электролиты.",
          when: "Нет мочи, спутанность или не удерживается вода — ко врачу." },
        /* --- Инфекции, кожа, ЛОР --- */
        { id: "wound_infection", name: "Инфекция раны или абсцесс", spec: "Хирург · терапевт", grp: "physical", ac: true, inf: true,
          sx: { wound_red: 4, wound_pus: 3, red_streak: 3, fever: 1, slow_heal: 1, lymph_pain: 2, lymph_swell: 1, fever_high: 1 },
          mods: [["in_kind", "wound", 2], ["skin_kind", "wound", 2]],
          note: "Покраснение и гной в ране с температурой — присоединение инфекции.",
          now: "Не давить, обработать вокруг, показаться хирургу.",
          when: "Красная полоса, температура или сильная боль — скорая." },
        { id: "scabies", name: "Чесотка или кожные паразиты", spec: "Дерматолог", grp: "physical",
          sx: { itching: 3, itch_night: 3, rash_small_red: 2, rash_folds: 3, hives_acute: 1, pets_itch: 2, rash_contact: 1 },
          mods: [["skin_where", "folds", 2], ["skin_kind", "itch", 1]],
          note: "Сильный ночной зуд между пальцами и в складках кожи.",
          now: "Не чесать, постирать бельё при высокой температуре, к дерматологу.",
          when: "Зуд не проходит 2 недели или есть гнойные расчёсы." },
        { id: "eczema", name: "Экзема или дерматит", spec: "Дерматолог", grp: "physical", ch: true,
          sx: { eczema_skin: 4, rash: 2, itching: 3, dry_skin: 2, skin_peel: 2, allergy_eczema: 2, rash_folds: 2, allergy_sweat: 1 },
          mods: [["skin_kind", "dry", 2], ["skin_kind", "itch", 1], ["skin_fast", "fever", 1]],
          note: "Зудящие сухие пятна и шелушение — воспаление кожи.",
          now: "Мягкое увлажнение без отдушек, не мыться горячим, не чесать.",
          when: "Мокнутие, трещины или присоединилась инфекция." },
        { id: "psoriasis", name: "Псориаз", spec: "Дерматолог", grp: "physical", ch: true,
          sx: { skin_peel: 2, rash: 2, itching: 2, dry_skin: 2, nail_change: 2, joint_pain: 1 },
          note: "Шелушащиеся пятна и изменения ногтей — повод к дерматологу.",
          now: "Увлажнение, не травмировать кожу, записаться к дерматологу.",
          when: "Пятна быстро растут или есть боль в суставах." },
        { id: "fungal", name: "Грибок кожи или ногтей", spec: "Дерматолог", grp: "physical", ch: true,
          sx: { fungus_skin: 4, fungus_feet: 3, fungus_nails: 3, nail_fungus: 3, itching: 2, skin_peel: 2, foot_pain: 1, genital_itch: 2, nail_change: 1 },
          mods: [["skin_where", "limbs", 1], ["skin_kind", "itch", 1]],
          note: "Шелушение между пальцами и зуд в паху — типичная грибковая инфекция.",
          now: "Сушить кожу и обувь, не носить чужое, мазь — по назначению врача.",
          when: "Не проходит 2 недели или кожа покраснела и отекла." },
        { id: "herpes", name: "Герпес", spec: "Терапевт · дерматолог", grp: "physical", ac: true,
          sx: { herpes_lips: 4, mouth_ulcer: 2, lip_crack: 2, fever: 1, lymph_swell: 1 },
          note: "Пузырьки на губах с покалыванием — вирус герпеса.",
          now: "Не целовать детей и не трогать глаза, противовирусное по инструкции.",
          when: "Высыпания около глаз или температура с сильной болью." },
        { id: "stomatitis", name: "Стоматит", spec: "Терапевт · стоматолог", grp: "physical", ac: true,
          sx: { mouth_ulcer: 4, lip_crack: 2, bad_breath: 1, throat_dry: 1 },
          mods: [["de_kind", "ulcer", 2]],
          note: "Болезненные язвочки во рту — часто реакция на травму или инфекцию.",
          now: "Полоскание солевым раствором, не есть острое и горячее.",
          when: "Язвы не проходят 2 недели или их становится больше." },
        { id: "oral_candida", name: "Кандидоз полости рта", spec: "Терапевт · стоматолог", grp: "physical", ac: true,
          sx: { tongue_white: 4, mouth_ulcer: 1, throat_dry: 1, bad_breath: 1, gum_swell: 1 },
          mods: [["de_kind", "breath", 1]],
          note: "Белый налёт на языке, который тяжело снять.",
          now: "Не соскабливать грубо, полоскание, обратиться к врачу.",
          when: "Налёт не проходит неделю или трудно глотать." },
        { id: "dental_caries", name: "Кариес или пульпит", spec: "Стоматолог", grp: "physical", ch: true,
          sx: { tooth_pain: 4, tooth_sensitive: 3, gum_swell: 2, bad_breath: 1 },
          mods: [["de_kind", "pain", 2]],
          note: "Боль в зубе и реакция на холодное — повод к стоматологу.",
          now: "Не греть щёку, обезболивающее по инструкции, записаться к стоматологу.",
          when: "Опухла щёка или десна, температура — срочно к стоматологу." },
        { id: "gingivitis", name: "Гингивит или пародонтит", spec: "Стоматолог", grp: "physical", ch: true,
          sx: { gums_blood: 3, gum_swell: 2, bad_breath: 2, tooth_pain: 1, tooth_sensitive: 1 },
          mods: [["de_kind", "gum", 2]],
          note: "Кровоточивость и отёк дёсен — воспаление.",
          now: "Мягкая щётка, не давить, профессиональная гигиена.",
          when: "Шатается зуб или десна резко опухла — к стоматологу." },
        { id: "lyme", name: "Клещевая инфекция (боррелиоз)", spec: "Терапевт · инфекционист", grp: "physical", ac: true, inf: true, urgent: true,
          sx: { tick_bite: 4, rash_ring: 4, fever: 1, muscle_pain: 1, joint_pain: 1, headache: 1, fatigue: 1, rash_fever: 1 },
          mods: [["in_kind", "tick", 2]],
          note: "Кольцевидная сыпь после укуса клеща требует антибиотика по назначению врача.",
          now: "Записать дату укуса, не откладывая обратиться к врачу.",
          when: "Сейчас, в первые дни после укуса." },
        { id: "fever_unknown", name: "Лихорадка неясного генеза", spec: "Терапевт", grp: "physical", ch: true, inf: true,
          sx: { fever: 2, fever_3days: 2, fever_week: 3, fever_unexplained: 3, night_fever: 2, sweat_night: 2, weight_loss: 2, lymph_swell: 1, weakness: 1 },
          note: "Температура без явных симптомов дольше недели требует осмотра и анализов.",
          now: "Термометрия утром и вечером, записать потливость и вес.",
          when: "Температура держится неделю или есть потеря веса." },
        { id: "tuberculosis", name: "Туберкулёз (исключить)", spec: "Фтизиатр · терапевт", grp: "physical", ch: true, inf: true, urgent: true,
          sx: { cough_long: 3, blood_spit: 3, sweat_night: 2, weight_loss: 2, fever: 1, fever_week: 2, weakness: 1, night_fever: 1 },
          mods: [["resp_cough", "blood", 2]],
          note: "Длительный кашель с ночной потливостью и потерей веса требует исключить туберкулёз.",
          now: "Не откладывать, сдать анализ мокроты и сделать флюорографию.",
          when: "Кровь в мокроте или температура держится неделю — к врачу срочно." },
        { id: "sepsis", name: "Сепсис или тяжёлая инфекция (скорая)", spec: "Скорая", grp: "physical", ac: true, inf: true, urgent: true,
          sx: { fever_high: 2, fever_3days: 2, confusion: 3, dyspnea_rest: 2, petechiae: 3, red_streak: 2, weakness: 2, cold_sweat: 1, low_temp: 1 },
          note: "Высокая температура со спутанностью и сыпью — угрожающее состояние.",
          now: "Вызвать 112 немедленно.",
          when: "Сейчас." },
        { id: "mono", name: "Инфекционный мононуклеоз", spec: "Терапевт · инфекционист", grp: "physical", ac: true, inf: true,
          sx: { fever: 2, sore_throat: 2, lymph_swell: 3, lymph_pain: 1, fatigue: 2, throat_plaque: 2, tonsil_swell: 2, night_fever: 1, appetite_lost: 1 },
          note: "Долгая температура, увеличенные лимфоузлы и налёт в горле.",
          now: "Покой, питьё. Анализ крови по назначению врача.",
          when: "Трудно дышать, увеличилась селезёнка или температура держится больше недели." },
        { id: "helminth", name: "Глистная инвазия", spec: "Терапевт · инфекционист", grp: "physical",
          sx: { parasites: 3, anal_itch: 2, belly_ache: 1, diarrhea: 1, appetite_lost: 1, weight_loss: 1, fatigue: 1, rash: 1, pets_itch: 1 },
          note: "Зуд в заднем проходе и подозрение на глистов — сдать анализ.",
          now: "Соблюдать гигиену, сдать кал на яйца глистов.",
          when: "Потеря веса, сильные боли или кровь в стуле." },
        { id: "food_allergy", name: "Пищевая аллергия", spec: "Аллерголог", grp: "physical",
          sx: { allergy_food: 3, hives: 2, urticaria: 2, allergy_swell_lip: 1, itching: 2, diarrhea: 1, nausea: 1, belly_ache: 1 },
          mods: [["al_trigger", "food", 2]],
          note: "Сыпь и зуд после конкретной еды.",
          now: "Убрать продукт, записывать, что ели.",
          when: "Отёк губ, языка или горла — скорая." },
        { id: "drug_allergy", name: "Лекарственная аллергия", spec: "Терапевт · аллерголог", grp: "physical", ac: true,
          sx: { allergy_meds: 3, rash: 3, itching: 2, hives: 1, fever: 1, allergy_swell_lip: 1, skin_peel: 1 },
          mods: [["al_trigger", "meds", 2]],
          note: "Сыпь после нового лекарства — возможна аллергия.",
          now: "Отменить подозрительное лекарство (не антибиотик без совета врача), записать название.",
          when: "Отёк лица, затруднённое дыхание или температура — скорая." }
    ]);

    /* Психическое здоровье и сон. */
    SV_COND = SV_COND.concat([
        { id: "insomnia", name: "Бессонница или нарушение сна", spec: "Сомнолог · терапевт", grp: "physical", ch: true,
          sx: { insomnia: 3, early_wake: 2, sleep_wake3: 2, day_sleepy: 2, sleep_late: 2, sleep_screen: 2, not_rested: 2, sleep_restless: 1, sleep_shift: 1, sleep_lt5h: 2 },
          mods: [["sl_kind", "fall", 2], ["sl_kind", "wake", 1], ["sl_kind", "early", 1], ["sl_hours", "lt5", 2], ["sl_day", "broken", 1]],
          note: "Трудности с засыпанием и поверхностный сон без соматических причин.",
          now: "Фиксированное время подъёма, час без экрана, прохладная комната.",
          when: "Через 2 недели режима сон не наладился или днём вырубает." },
        { id: "sleep_apnea", name: "Апноэ во сне", spec: "Сомнолог", grp: "physical", ch: true,
          sx: { snore: 3, night_breath_stop: 4, day_sleepy: 3, sleep_wake3: 1, head_morning: 2, not_rested: 2, sleep_restless: 1 },
          mods: [["sl_snore", "stop", 4], ["sl_snore", "yes", 2], ["sl_day", "sleepy", 2], ["sl_day", "nap", 2], ["sl_hours", "7plus", 1]],
          note: "Храп с остановками дыхания и дневная сонливость — повод проверить дыхание во сне.",
          now: "Спать на боку, не пить алкоголь вечером, записать видео сна.",
          when: "Остановки дыхания замечены — к сомнологу." },
        { id: "restless_legs", name: "Синдром беспокойных ног", spec: "Невролог · сомнолог", grp: "physical", ch: true,
          sx: { restless_legs: 4, leg_numb: 1, muscle_cramp: 1, insomnia: 2, not_rested: 1, tingling: 1 },
          note: "Неприятное ощущение в ногах вечером, проходит от движения.",
          now: "Не сидеть долго вечером, растяжка перед сном, проверить железо.",
          when: "Мешает спать почти каждую ночь." },
        { id: "sleep_paralysis", name: "Сонный паралич или ночные пробуждения", spec: "Сомнолог · невролог", grp: "physical",
          sx: { sleep_paralysis: 4, sleep_jerk: 2, nightmares: 1, insomnia: 1, not_rested: 1, sleep_talk: 1 },
          note: "Просыпания с невозможностью пошевелиться и страхом.",
          now: "Не спать на спине, регулярный режим, меньше стресса перед сном.",
          when: "Повторяется часто или есть дневная сонливость — к сомнологу." },
        { id: "chronic_fatigue", name: "Синдром хронической усталости", spec: "Терапевт", grp: "physical", ch: true,
          sx: { chronic_fatigue: 4, fatigue: 2, not_rested: 2, always_tired_wake: 2, no_energy_morning: 1, muscle_pain: 1, concentration: 2, headache: 1, insomnia: 1, low_mood: 1, fog: 1 },
          note: "Усталость не проходит после отдыха и держится месяцами.",
          now: "Щадящий режим, дневник энергии, исключить дефициты и болезни щитовидной железы.",
          when: "Усталость больше месяца или усиливается." },
        { id: "postviral", name: "Постковидное состояние или после инфекции", spec: "Терапевт", grp: "physical", ch: true,
          sx: { chronic_fatigue: 2, cough_long: 1, dyspnea: 1, weakness: 2, headache: 1, concentration: 1, not_rested: 1, sick_contact: 1, covid_contact: 1, fog: 1 },
          note: "Слабость и туман после перенесённой инфекции.",
          now: "Постепенно возвращать нагрузку, не форсировать.",
          when: "Одышка, боли в груди или слабость не проходят месяц." },
        { id: "vitamin_deficit", name: "Дефицит витаминов или микроэлементов", spec: "Терапевт", grp: "physical", ch: true,
          sx: { fatigue: 2, hair_loss: 2, hair_thin: 2, hair_dry: 1, nails_brittle: 2, cold_hands: 1, muscle_cramp: 2, tingling: 1, low_mood: 1, pale_skin: 1, dry_skin: 1 },
          note: "Ломкие ногти, сухая кожа и упадок сил — частые спутники дефицитов.",
          now: "Сдать анализы, не пить БАДы вслепую.",
          when: "Симптомы держатся месяцами." },
        { id: "depression", name: "Депрессивный эпизод", spec: "Психотерапевт · психиатр", grp: "mental", ch: true,
          sx: { low_mood: 3, apathy: 3, anhedonia: 3, no_interest: 2, emptiness: 2, hopelessness: 2, hopeless_future: 2, tearful: 2, crying_spells: 2, guilt: 2, worthlessness: 2, self_blame: 1, low_confidence: 2, concentration: 2, slow_mind: 2, indecision: 1, insomnia: 2, early_wake: 2, appetite_lost: 2, low_mood_morning: 2, mood_evening_better: 1, fatigue: 1, low_libido: 1, emotional_blunt: 1 },
          mods: [["mo_interest", "no", 3], ["mo_energy", "noforce", 2], ["mo_energy", "all", 1], ["mo_morning", "yes", 1], ["em_kind", "emotion", 1]],
          note: "Подавленность, потеря интереса и нарушения сна больше двух недель — рабочая версия для специалиста.",
          now: "Не оставаться одному, держать простой режим сна и еды. Записаться к психотерапевту.",
          when: "Почти каждый день дольше 2 недель или есть мысли о вреде себе — к врачу срочно." },
        { id: "anxiety", name: "Тревожное расстройство", spec: "Психотерапевт", grp: "mental", ch: true,
          sx: { anxiety: 3, fear: 2, tension: 2, uncontrollable_worry: 2, worry_work: 1, worry_family: 1, rumination: 2, startle: 2, restless: 2, insomnia: 2, concentration: 1, irritability: 1, social_fear: 1, avoid_crowds: 1, chest_tight_anx: 2 },
          mods: [["an_freq", "daily", 2], ["an_freq", "constant", 3], ["an_body", "muscle", 1], ["an_avoid", "yes", 1]],
          note: "Постоянная тревога с телесным напряжением и плохим сном — повод к психотерапевту.",
          now: "Дыхание на длинном выдохе, меньше кофеина, одна прогулка в день.",
          when: "Почти каждый день дольше 2 недель." },
        { id: "panic", name: "Панические атаки", spec: "Психотерапевт · психиатр", grp: "mental",
          sx: { panic: 4, panic_breath: 3, panic_tingle: 2, panic_dizzy: 2, panic_fear_death: 3, anxiety: 2, fear: 2, chest_tight: 1, chest_tight_anx: 1, fast_pulse: 1 },
          mods: [["an_freq", "attacks", 4], ["an_body", "heart", 2], ["an_body", "breath", 2], ["an_chest", "press", 1], ["an_chest", "radiate", 1]],
          note: "Приступы с сердцебиением и нехваткой воздуха — типичная картина паники.",
          now: "Не бежать от ощущений: ровный длинный выдох, назвать 5 предметов вокруг.",
          when: "Приступы повторяются или появляется страх выходить — к специалисту." },
        { id: "ocd", name: "ОКР (обсессивно-компульсивное расстройство)", spec: "Психотерапевт · психиатр", grp: "mental", ch: true,
          sx: { obsessive_thoughts: 3, rituals: 3, check_door: 3, count_ritual: 3, health_anxiety: 1, anxiety: 2, rumination: 1 },
          note: "Навязчивые мысли и ритуалы отнимают время и мешают жить.",
          now: "Записывать мысли и ритуалы, не усиливать проверки.",
          when: "Ритуалы занимают больше часа в день — к специалисту." },
        { id: "ptsd", name: "ПТСР или последствия стресса", spec: "Психотерапевт", grp: "mental", ch: true,
          sx: { flashbacks: 4, nightmares: 3, startle: 2, isolation: 2, emotional_blunt: 2, memory_blackout: 2, dissociation: 2, panic: 1, anxiety: 2, insomnia: 2, avoid_crowds: 1 },
          mods: [["em_kind", "memory", 1]],
          note: "Возвращающиеся воспоминания и избегание после тяжёлого события.",
          now: "Не оставаться один на один, найти безопасное место, записаться к психотерапевту.",
          when: "Симптомы держатся больше месяца или мешают спать и работать." },
        { id: "social_anx", name: "Социальная тревога", spec: "Психотерапевт", grp: "mental", ch: true,
          sx: { social_fear: 4, avoid_public: 3, avoid_crowds: 2, shame_after: 2, shame: 1, anxiety: 2, isolation: 1, fear: 1 },
          mods: [["an_avoid", "yes", 1]],
          note: "Страх и стыд в общении мешают встречам и работе.",
          now: "Начинать с коротких контактов, записывать, что реально произошло.",
          when: "Избегание сужает жизнь или держится месяцами." },
        { id: "burnout", name: "Выгорание или перегрузка", spec: "Психолог · терапевт", grp: "mental", ch: true,
          sx: { burnout: 4, chronic_fatigue: 2, apathy: 2, isolation: 2, irritability: 2, concentration: 1, insomnia: 2, anxiety: 1, fatigue: 2, head_pressure: 1, emotional_blunt: 1 },
          mods: [["mo_energy", "noforce", 1], ["mo_energy", "all", 1], ["sl_day", "broken", 1]],
          note: "Истощение после долгой нагрузки с безразличием и раздражительностью.",
          now: "Снизить нагрузку хотя бы на день, вернуть сон и еду, не решать всё сразу.",
          when: "Не проходит 2 недели отдыха или присоединяется подавленность." },
        { id: "bipolar", name: "Биполярное расстройство (подозрение)", spec: "Психиатр", grp: "mental", ch: true,
          sx: { mood_high: 4, mood_swings: 2, emotional_swings_fast: 2, impulsivity: 2, insomnia: 2, anger_outburst: 1, irritability: 1, mood_swings: 2 },
          note: "Периоды необычного подъёма и спада — консультация психиатра.",
          now: "Вести дневник настроения и сна, не принимать решения на пике.",
          when: "Подъём с бессонницей и импульсивностью — к психиатру." },
        { id: "adhd", name: "СДВГ (подозрение)", spec: "Психотерапевт · психиатр", grp: "mental", ch: true,
          sx: { concentration: 2, procrastination: 2, impulsivity: 2, indecision: 2, slow_mind: 1, restless: 2, overthinking: 1, memory_short: 1 },
          note: "Стойкие трудности с вниманием и импульсивностью с детства.",
          now: "Короткие задачи по таймеру, дневник отвлечений.",
          when: "Мешает учёбе, работе или отношениям — к специалисту." },
        { id: "psychosis", name: "Психотическое состояние (психиатр, срочно)", spec: "Психиатр · скорая", grp: "mental", urgent: true,
          sx: { voices: 4, paranoid_thoughts: 3, delusions: 3, confusion: 2, aggression: 1, isolation: 2, dissociation: 1 },
          mods: [["em_kind", "voices", 4], ["em_kind", "paranoid", 4]],
          note: "Голоса, странные убеждения или выраженная подозрительность — повод для срочной консультации психиатра.",
          now: "Не оставаться одному. Вызвать психиатрическую помощь или 112 при опасности.",
          when: "Сейчас." },
        { id: "eating_disorder", name: "Расстройство пищевого поведения", spec: "Психотерапевт · психиатр", grp: "mental", ch: true,
          sx: { binge: 3, binge_night: 2, strict_eating: 3, purging: 3, laxative_misuse: 3, body_hate: 2, body_weight_check: 2, body_mirror: 2, binge_guilt: 2, food_calc: 2, food_obsess: 2, food_control_lost: 2, food_restrict: 2, food_fear: 2, weight_anxiety: 2, binge_fast: 1, weight_loss: 1 },
          mods: [["ea_kind", "binge", 2], ["ea_kind", "restrict", 2], ["ea_kind", "purge", 3], ["ea_kind", "guilt", 1], ["ea_kind", "count", 1], ["ea_freq", "daily", 1], ["ea_weight", "low", 2]],
          note: "Цикл перееданий, ограничений и вины с фокусом на вес.",
          now: "Не оставаться с этим наедине, обратиться к психотерапевту и терапевту.",
          when: "Есть рвота, слабость или вес сильно ниже нормы — к врачу срочно." },
        { id: "substance", name: "Зависимость или злоупотребление", spec: "Психотерапевт · нарколог", grp: "mental", ch: true,
          sx: { cravings: 4, insomnia: 1, irritability: 2, anxiety: 2, low_mood: 1, sleep_late: 1, impulsivity: 1 },
          note: "Тяга и потеря контроля над употреблением.",
          now: "Убрать доступ, рассказать близкому, обратиться к специалисту.",
          when: "Есть ломка, провалы памяти или проблемы с работой и деньгами." },
        { id: "somatization", name: "Соматизация тревоги", spec: "Терапевт · психотерапевт", grp: "mental",
          sx: { tension: 2, chest_tight: 2, head_pressure: 1, anxiety: 2, dizziness: 1, bloating: 1, fatigue: 1, palpitations: 1, nausea: 1, chest_tight_anx: 2 },
          note: "Телесные симптомы повторяются на фоне напряжения, без органической причины.",
          now: "Проверить базовые анализы, затем работать с тревогой.",
          when: "Новые симптомы или они мешают жить." }
    ]);

    /* Убираем пустые/нулевые ключи веса (страховка от опечаток в sx).
       Ключи, которых нет в банке симптомов, вычищаются позже — в svBuildInfo,
       когда buildSymptoms() уже наполнил SYM_BY_ID. */
    (function () {
        var i, c, k;
        for (i = 0; i < SV_COND.length; i++) {
            c = SV_COND[i];
            for (k in c.sx) {
                if (!Object.prototype.hasOwnProperty.call(c.sx, k)) continue;
                if (!(c.sx[k] > 0)) delete c.sx[k];
            }
        }
    })();
    function svDropUnknownSx() {
        var i, c, k;
        for (i = 0; i < SV_COND.length; i++) {
            c = SV_COND[i];
            for (k in c.sx) {
                if (!Object.prototype.hasOwnProperty.call(c.sx, k)) continue;
                if (!SYM_BY_ID[k]) delete c.sx[k];
            }
        }
    }

    /* --- Скоринг --- */
    function svWhy(c, matched, reasons) {
        var parts = [], ms = matched.slice(0, 4), i, total = 0, k;
        for (k in c.sx) if (Object.prototype.hasOwnProperty.call(c.sx, k)) total++;
        if (ms.length) parts.push("Совпало: " + ms.map(function (n) { return "«" + n + "»"; }).join(", ") + " — " + matched.length + " из " + total + " ключевых признаков.");
        if (reasons && reasons.length) parts.push("По ответам: " + reasons.slice(0, 3).join(", ") + ".");
        return parts.join(" ");
    }

    /* --- Красные флаги --- */
    function svFlags(S, a) {
        a = a || {};
        var out = [], seen = {};
        function add(level, title, why) {
            if (seen[title]) return;
            seen[title] = 1;
            out.push({ level: level, title: title, why: why });
        }
        var feverNow = a.temp === "sub" || a.temp === "high" || a.temp === "veryhigh" || a.temp === "low";
        var chest = S.chest_pain || S.chest_pressure || S.chest_pain_left || S.chest_burn || S.chest_discomfort || S.blood_clot_chest;
        if (chest || a.card_chest === "press" || a.card_chest === "radiate") add("call", "Боль или давление в груди", "Такое сочетание проверяют как сердечный приступ — не ждите и не едьте за рулём сами.");
        if (S.cold_sweat && (S.chest_pain || S.chest_pressure || S.dyspnea)) add("call", "Холодный пот с болью в груди", "Признак сердечной катастрофы — вызывайте скорую.");
        if (S.face_droop || S.weak_side || S.speech_loss || S.slurred_speech || S.face_numb || a.neuro_sign === "weak" || a.neuro_sign === "speech") add("call", "Признаки инсульта", "Слабость, онемение лица или нарушение речи — счёт на минуты. Звоните 112.");
        if (S.seizure || S.unconscious || a.neuro_sign === "seizure" || a.neuro_sign === "faint") add("call", "Потеря сознания или судороги", "Нужен срочный осмотр невролога; при повторном приступе — скорая.");
        if (S.thunder_head || a.head_char === "thunder") add("call", "Внезапная самая сильная боль в жизни", "Боль как удар — срочно исключают кровоизлияние.");
        if ((S.neck_stiff || a.head_neck === "stiff") && (feverNow || S.fever || S.fever_high || S.subfebrile || S.fever_3days)) add("call", "Температура и жёсткая шея", "Сочетание требует срочно исключить менингит.");
        if (S.allergy_swell_tongue || S.allergy_swell_throat || S.allergy_swell_lip || a.al_swell === "tongue" || a.al_swell === "throat" || a.al_swell === "lips") add("call", "Отёк лица, языка или горла", "Это может мешать дышать. Звоните 112 немедленно.");
        if (S.blood_clot_chest) add("call", "Внезапная одышка и боль в груди", "Похоже на тромбоэмболию — вызовите скорую.");
        if (S.vomit_blood || a.gi_vomit === "blood") add("call", "Кровь в рвоте", "Возможное внутреннее кровотечение — скорая помощь.");
        if (S.red_streak) add("call", "Красная полоса от раны", "Похоже на тяжёлую инфекцию — к врачу немедленно.");
        if (S.fever_high && S.confusion) add("call", "Высокая температура со спутанным сознанием", "Скорая помощь.");
        if (S.petechiae) add("soon", "Точечные кровоизлияния на коже", "Нужен срочный анализ крови.");
        if (S.blood_clot_leg || a.card_legs === "one" || a.bl_clot === "yes") add("soon", "Опухла и болит одна нога", "Нужно срочно исключить тромбоз вен — к врачу сегодня.");
        if (S.dyspnea_rest || S.dyspnea_lying || a.resp_breath === "rest") add("soon", "Одышка в покое", "Требует срочной оценки сердца и лёгких.");
        if (S.blood_spit || a.resp_cough === "blood") add("soon", "Кровь в мокроте", "Нужен осмотр врача в ближайшее время, не откладывайте.");
        if (S.blood_stool || S.black_stool || a.gi_stool === "blood" || a.gi_stool === "black") add("soon", "Кровь или чёрный стул", "Возможное внутреннее кровотечение — к врачу сегодня.");
        if (S.blood_urine || a.uro_urine === "blood") add("soon", "Кровь в моче", "Нужен срочный осмотр уролога.");
        if (S.eye_red_pain || S.eye_flash || a.ey_kind === "pain" || a.ey_kind === "flash") add("soon", "Боль в глазу или вспышки", "Срочно к офтальмологу: можно потерять зрение.");
        if (S.eye_flash && S.eye_floaters) add("soon", "Вспышки и мушки перед глазами", "Повод срочно проверить сетчатку.");
        if (S.fever_high || a.temp === "veryhigh" || S.fever_above_39) add("soon", "Температура выше 39", "Нужен осмотр врача, особенно если температура плохо переносится.");
        if ((S.fever_3days || S.fever_week || S.fever_unexplained) && !(S.fever_high || a.temp === "veryhigh")) add("doctor", "Температура держится 3 дня и больше", "Нужен очный осмотр терапевта.");
        if (S.voices || S.paranoid_thoughts || S.delusions || a.em_kind === "voices" || a.em_kind === "paranoid") add("soon", "Голоса или странные убеждения", "Нужна консультация психиатра в ближайшее время.");
        if (S.self_harm || S.suicidal || a.mo_self === "now" || a.an_self === "now" || a.em_self === "now") add("call", "Мысли о вреде себе", "Не оставайтесь один на один — позвоните прямо сейчас: 8-800-2000-122 или 112.");
        if (S.testicle_pain || S.scrotum_pain) add("soon", "Острая боль в мошонке", "Срочно к урологу: нельзя упустить время.");
        if (S.wound_pus && (S.fever || S.red_streak || S.fever_high)) add("soon", "Гной из раны с температурой", "Нужен хирург сегодня.");
        if (S.jaundice) add("soon", "Пожелтели глаза или кожа", "Нужен срочный осмотр и анализы.");
        if ((S.pregnancy_possible || S.pregnancy_test_pos || a.rep_preg === "yes" || a.rep_preg === "maybe") && (S.period_between || S.belly_low || S.period_heavy)) add("soon", "Кровотечение или боль при возможной беременности", "Срочно к акушеру-гинекологу.");
        if (S.breast_lump) add("doctor", "Уплотнение в груди", "Нужен осмотр маммолога и УЗИ/маммография.");
        if (S.mole_change) add("doctor", "Изменилась родинка", "Покажитесь дерматологу — важно исключить перерождение.");
        if (S.parasites || S.tick_bite) add("doctor", "Укус клеща или подозрение на паразитов", "Обратитесь к терапевту для анализов.");
        return out;
    }

    function svAnalyze(syms, ans) {
        ans = ans || {};
        var S = svSymSet(syms), list = [], i, c, k, w, total, base, matched, mods, score, maxPossible, conf;
        for (i = 0; i < SV_COND.length; i++) {
            c = SV_COND[i];
            base = 0; total = 0; matched = [];
            for (k in c.sx) {
                if (!Object.prototype.hasOwnProperty.call(c.sx, k)) continue;
                w = c.sx[k];
                total += w;
                if (S[k]) { base += w; matched.push(SYM_BY_ID[k] ? SYM_BY_ID[k].name : k); }
            }
            if (!matched.length) continue;
            mods = svCondMods(c, ans, S);
            score = base + mods.delta;
            if (c.ac && (ans.dur === "h" || ans.dur === "d")) score += 1;
            if (c.ch && (ans.dur === "m" || ans.dur === "y")) score += 1.2;
            if (c.inf) {
                if (ans.temp === "high") score += 1.5;
                else if (ans.temp === "veryhigh") score += 2;
                else if (ans.temp === "sub") score += 0.8;
            }
            if (c.grp === "physical" && ans.trend === "worse" && (Number(ans.intensity) || 0) >= 7) score += 0.4;
            if (!(score > 0)) continue;
            maxPossible = Math.min(total, 14) * 1.18 + (c.ac ? 1 : 0) + (c.ch ? 1.2 : 0) + (c.inf ? 2 : 0) + 3 + 2;
            conf = Math.round(Math.max(12, Math.min(94, 100 * score / maxPossible)));
            list.push({
                id: c.id, title: c.name, spec: c.spec, grp: c.grp, conf: conf, score: score,
                because: svWhy(c, matched, mods.reasons), matched: matched.slice(0, 8),
                note: c.note, now: c.now, when: c.when, urgent: c.urgent === true
            });
        }
        list.sort(function (x, y) { return (y.conf - x.conf) || (y.score - x.score); });
        var physical = [], mental = [], j;
        for (j = 0; j < list.length; j++) {
            if (list[j].grp === "mental") { if (mental.length < 3) mental.push(list[j]); }
            else if (physical.length < 4) physical.push(list[j]);
        }
        if (!physical.length && !mental.length) {
            physical.push({
                id: "fallback", title: "Плановый разбор у терапевта", spec: "Терапевт", grp: "physical", conf: 20, score: 0,
                because: "Явных совпадений с базой мало — нужен осмотр врача.", matched: [],
                note: "Начните с терапевта: он направит к нужному специалисту.",
                now: "Записать ответы и что изменилось за сутки.",
                when: "Если станет хуже или не пройдёт за 2–3 дня."
            });
        }
        var selfHarm = !!(S.self_harm || S.suicidal || ans.mo_self === "now" || ans.an_self === "now" || ans.em_self === "now");
        return { physical: physical, mental: mental, flags: svFlags(S, ans), selfHarm: selfHarm };
    }

    function svDirs(res) {
        var out = [], p = arrOf(res && res.physical), m = arrOf(res && res.mental), i;
        for (i = 0; i < p.length; i++) out.push(p[i]);
        for (i = 0; i < m.length; i++) out.push(m[i]);
        return out;
    }

    function svTrendLabel(t) {
        if (t === "better") return "стало лучше";
        if (t === "worse") return "стало хуже";
        if (t === "same") return "без изменений";
        if (t === "new") return "впервые сегодня";
        return "";
    }

    /* --- совместимость со старыми осмотрами --- */
    function quizTopicDef(id) {
        for (var i = 0; i < QUIZ_TOPICS.length; i++) if (QUIZ_TOPICS[i].id === id) return QUIZ_TOPICS[i];
        return null;
    }

    function quizTopicName(id) {
        if (id === "survey") return "РАЗБОР СИМПТОМОВ";
        var t = quizTopicDef(id);
        return t ? t.name : "";
    }

    function quizAnswerList(topic, ans) {
        return [];
    }

    function normExam(raw) {
        var o = objOf(raw), id = String(o.id || ""), date = String(o.date || ""), topic = String(o.topic || "");
        var isSurvey = topic === "survey";
        if (!ID_RE.test(id) || !DATE_RE.test(date) || (!QUIZ_Q[topic] && !isSurvey)) return null;
        var answers = [], arr = arrOf(o.answers), i, x, qid, q, v, lab;
        for (i = 0; i < arr.length && answers.length < 30; i++) {
            x = objOf(arr[i]);
            qid = String(x.qid || ""); q = String(x.q || ""); v = String(x.v || ""); lab = String(x.a || "");
            if (!/^[a-z0-9_]{1,24}$/.test(qid) || !q || q.length > 180) continue;
            if (!v || v.length > 24 || !lab || lab.length > 90) continue;
            answers.push({ qid: qid, q: q.slice(0, 180), v: v, a: lab.slice(0, 90) });
        }
        if (!answers.length) return null;
        var syms = [], srcSyms = arrOf(o.syms), k;
        for (k = 0; k < srcSyms.length && syms.length < 24; k++) {
            var sid = String(srcSyms[k] || "");
            if (SYM_BY_ID[sid]) syms.push(sid);
        }
        var intensity = Math.round(num(o.intensity, 0));
        if (!(intensity >= 1 && intensity <= 10)) intensity = 0;
        var trend = String(o.trend || "");
        if (trend !== "new" && trend !== "better" && trend !== "same" && trend !== "worse") trend = "";
        var res = objOf(o.result), dirs = [], flags = [], j, d, f, src;
        src = arrOf(res.directions);
        for (j = 0; j < src.length && dirs.length < 7; j++) {
            d = objOf(src[j]);
            if (!d.title) continue;
            var conf = Math.round(num(d.conf, 0));
            if (!(conf >= 0 && conf <= 100)) conf = 0;
            dirs.push({
                title: String(d.title).slice(0, 90),
                spec: String(d.spec || "").slice(0, 90),
                grp: d.grp === "mental" ? "mental" : "physical",
                conf: conf,
                because: String(d.because || "").slice(0, 260),
                note: String(d.note || "").slice(0, 220),
                now: String(d.now || "").slice(0, 220),
                when: String(d.when || "").slice(0, 220),
                matched: arrOf(d.matched).slice(0, 8).map(function (s) { return String(s).slice(0, 70); })
            });
        }
        src = arrOf(res.flags);
        for (j = 0; j < src.length && flags.length < 6; j++) {
            f = objOf(src[j]);
            if (!f.title) continue;
            var lvl = String(f.level || "");
            if (lvl !== "call" && lvl !== "soon" && lvl !== "doctor") lvl = "soon";
            flags.push({ level: lvl, title: String(f.title).slice(0, 90), why: String(f.why || "").slice(0, 220) });
        }
        return {
            id: id, date: date, at: num(o.at, 0) || Date.now(),
            topic: topic, topicName: quizTopicName(topic),
            answers: answers,
            syms: syms,
            intensity: intensity,
            trend: trend,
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

    function svSymNameList(syms) {
        return arrOf(syms).map(function (id) { return symName(id); }).filter(function (x) { return !!x; });
    }

    /* Предыдущие разборы с похожими симптомами: для динамики по дням. */
    function svHistoryFor(st, syms, skipFirst) {
        var exams = arrOf(st && st.exams), prev = [], i, ex, es, overlap, j, k, has;
        var cur = {};
        for (j = 0; j < arrOf(syms).length; j++) cur[syms[j]] = 1;
        for (i = skipFirst ? 1 : 0; i < exams.length && prev.length < 5; i++) {
            ex = exams[i];
            if (!ex || ex.topic !== "survey") continue;
            es = arrOf(ex.syms);
            has = false;
            for (k = 0; k < es.length; k++) if (cur[es[k]]) { has = true; break; }
            if (!has) continue;
            prev.push({ date: ex.date, trend: ex.trend || "", intensity: ex.intensity || 0, count: es.length });
        }
        return prev;
    }

    /* --- UI-состояние опросника --- */
    function svUi() {
        var q = UI.quiz;
        if (!q || typeof q !== "object") q = {};
        if (!Array.isArray(q.syms)) q.syms = [];
        if (!q.answers || typeof q.answers !== "object") q.answers = {};
        if (typeof q.step !== "number" || !(q.step >= 0)) q.step = 0;
        if (typeof q.cat !== "string") q.cat = "";
        if (typeof q.search !== "string") q.search = "";
        if (typeof q.limit !== "number" || !(q.limit > 0)) q.limit = SV_MAX_LIMIT;
        if (q.result === undefined) q.result = null;
        if (typeof q.mode !== "string") q.mode = "";
        if (typeof q.topic !== "string") q.topic = "";
        UI.quiz = q;
        return q;
    }

    function svResetPick(keepSyms) {
        var q = svUi();
        q.mode = ""; q.topic = ""; q.step = 0; q.answers = {}; q.result = null; q.search = ""; q.cat = ""; q.limit = SV_MAX_LIMIT;
        if (!keepSyms) q.syms = [];
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    /* ---------- действия опросника ---------- */

    function quizStart(topic) {
        var q = svUi(), preset = SV_TOPIC_SYMS[topic] || [], i, arr = [];
        for (i = 0; i < preset.length; i++) if (SYM_BY_ID[preset[i]]) arr.push(preset[i]);
        if (!arr.length) { q.mode = ""; return; }
        q.syms = arr; q.answers = {}; q.step = 0; q.result = null; q.mode = "q"; q.topic = topic;
        click(520);
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    function quizBegin() {
        var q = svUi();
        if (!q.syms.length) return;
        q.answers = {}; q.step = 0; q.result = null; q.mode = "q"; q.topic = "";
        click(520);
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    function quizToggleSym(sid) {
        var q = svUi(), i;
        if (!SYM_BY_ID[sid]) return;
        for (i = 0; i < q.syms.length; i++) {
            if (q.syms[i] === sid) { q.syms.splice(i, 1); DOM.lastHtml = ""; render(); return; }
        }
        if (q.syms.length >= SV_MAX_SYMS) { toast("МАКСИМУМ " + SV_MAX_SYMS + " СИМПТОМОВ"); return; }
        q.syms.push(sid);
        click(360);
        DOM.lastHtml = "";
        render();
    }

    function quizSymOff(sid) {
        var q = svUi(), i;
        for (i = 0; i < q.syms.length; i++) if (q.syms[i] === sid) { q.syms.splice(i, 1); break; }
        click(320);
        DOM.lastHtml = "";
        render();
    }

    function quizCat(cat) {
        var q = svUi(), ok = (cat === "");
        if (!ok) for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].id === cat) ok = true;
        q.cat = ok ? cat : "";
        q.limit = SV_MAX_LIMIT;
        click(420);
        DOM.lastHtml = "";
        render();
    }

    function quizMore() {
        var q = svUi();
        q.limit = Math.min(SYMPTOMS.length, q.limit + SV_MAX_LIMIT);
        click(420);
        DOM.lastHtml = "";
        render();
    }

    function quizAnswer(qid, v) {
        var q = svUi(), path = svPath(q.syms, q.answers), cur = path[q.step], opt;
        if (!cur || cur.id !== qid) return;
        opt = svOptOf(qid, v);
        if (!opt) return;
        q.answers[qid] = v;
        q.step = q.step + 1;
        click(480);
        if (q.step >= svPath(q.syms, q.answers).length) quizFinish();
        else { DOM.lastHtml = ""; render(); quizScrollTop(); }
    }

    function quizBack() {
        var q = svUi(), path = svPath(q.syms, q.answers);
        if (q.step > 0) {
            q.step = q.step - 1;
            if (path[q.step]) delete q.answers[path[q.step].id];
            q.result = null;
        } else {
            q.mode = ""; q.result = null; q.answers = {}; q.step = 0;
        }
        click(400);
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    function quizRestart(topic) {
        var q = svUi();
        if (topic && SV_TOPIC_SYMS[topic]) { quizStart(topic); return; }
        q.mode = ""; q.step = 0; q.answers = {}; q.result = null; q.topic = "";
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    function quizFinish() {
        var q = svUi(), syms = q.syms.slice(), ans = q.answers;
        var res = svAnalyze(syms, ans);
        var dirs = svDirs(res);
        var danger = false, i;
        for (i = 0; i < res.flags.length; i++) if (res.flags[i].level === "call") danger = true;
        saveSurveyExam(q, res, syms, ans);
        var outFlags = res.flags;
        q.result = {
            directions: dirs, flags: outFlags, selfHarm: res.selfHarm,
            physical: res.physical, mental: res.mental,
            trend: ans.trend || "", intensity: num(ans.intensity, 0) || 0
        };
        q.mode = "res";
        click(660);
        sound("burst");
        DOM.lastHtml = "";
        render();
        quizScrollTop();
    }

    function quizAnswersList(syms, ans) {
        var out = [], path = svPath(syms, ans), i, q, o;
        for (i = 0; i < path.length; i++) {
            q = path[i];
            o = svOptOf(q.id, ans[q.id]);
            if (!o) continue;
            out.push({ qid: q.id, q: q.q, v: o[0], a: o[1] });
        }
        return out;
    }

    function saveSurveyExam(q, res, syms, ans) {
        try {
            var st = normalizeState(getState());
            var dirs = svDirs(res);
            var exam = {
                id: makeId("ex"), date: todayStr(), at: Date.now(),
                topic: "survey", topicName: quizTopicName("survey"),
                syms: syms, intensity: Math.round(num(ans.intensity, 0)) || 0, trend: ans.trend || "",
                answers: quizAnswersList(syms, ans),
                result: { directions: dirs, flags: res.flags, selfHarm: res.selfHarm }
            };
            var norm = normExam(exam);
            if (norm) { st.exams.unshift(norm); commit(st); }
        } catch (e) { /* результат всё равно покажем */ }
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
            var anchor = panel && panel.getBoundingClientRect ? panel : node;
            var y = anchor.getBoundingClientRect().top + (window.pageYOffset || 0) - 84;
            if (y < 0) y = 0;
            if (window.scrollTo) window.scrollTo({ top: y, behavior: reduce ? "auto" : "smooth" });
        } catch (e2) {}
    }

    function renderQuizKeepFocus() {
        var active = null, caret = 0;
        try {
            var d = doc();
            if (d && d.activeElement) active = d.activeElement;
            if (active && typeof active.selectionStart === "number") caret = active.selectionStart;
        } catch (e) { active = null; }
        DOM.lastHtml = "";
        render();
        try {
            if (active && attr(active, "data-hin") === "qsym") {
                var again = panelEl() && panelEl().querySelector ? panelEl().querySelector('[data-hin="qsym"]') : null;
                if (again && again.focus) { again.focus(); if (again.setSelectionRange) again.setSelectionRange(caret, caret); }
            }
        } catch (e2) {}
    }

    function svFilteredSyms(q) {
        var out = [], i, s, cat = q.cat, needle = q.search.toLowerCase();
        for (i = 0; i < SYMPTOMS.length; i++) {
            s = SYMPTOMS[i];
            if (cat && s.group !== cat) continue;
            if (needle) {
                var hay = (s.name + " " + (GROUP_LABEL[s.group] || "")).toLowerCase();
                if (hay.indexOf(needle) < 0) continue;
            }
            out.push(s);
        }
        return out;
    }

    function quizStartHtml(st) {
        var q = svUi(), exams = arrOf(st.exams), stats = quizStats(exams), h = [], i, t, s;
        var selected = {}, k;
        for (k = 0; k < q.syms.length; k++) selected[q.syms[k]] = 1;
        var list = svFilteredSyms(q), shown = list.slice(0, q.limit);
        h.push('<div class="h2-card h2q-start h2q-pane">');
        h.push('<div class="h2q-top"><span class="h2q-topic">РАЗБОР СИМПТОМОВ</span><span class="h2q-step">' + SYMPTOMS.length + ' симптомов</span></div>');
        h.push('<div class="h2q-ask">Что беспокоит?</div>');
        h.push('<div class="h2q-hint">Отметьте один или несколько симптомов. Дальше — уточняющие вопросы по системе, длительности, температуре и динамике. В конце — вероятные состояния, объяснение «почему» и красные флаги. Это не диагноз.</div>');
        h.push('<div class="h2q-searchrow"><input class="h2q-search" type="search" data-hin="qsym" value="' + esc(q.search) + '" placeholder="Поиск: кашель, боль, сыпь…" autocomplete="off" enterkeyhint="search" aria-label="Поиск симптома"></div>');
        h.push('<div class="h2q-sub">БЫСТРЫЙ СТАРТ ПО ОБЛАСТИ</div>');
        h.push('<div class="h2q-grid">');
        for (i = 0; i < QUIZ_TOPICS.length; i++) {
            t = QUIZ_TOPICS[i];
            h.push('<button type="button" class="h2q-tile" data-act="quiz-start" data-topic="' + esc(t.id) + '">' +
                '<span class="h2q-ico">' + (QUIZ_ICONS[t.id] || "") + '</span>' +
                '<span class="h2q-tl">' + esc(t.name) + '</span>' +
                '<span class="h2q-th">' + esc(t.hint) + '</span></button>');
        }
        h.push('</div>');
        h.push('<div class="h2q-sub">КАТЕГОРИИ</div>');
        h.push('<div class="h2q-cats">');
        h.push('<button type="button" class="h2q-cat' + (q.cat === "" ? " on" : "") + '" data-act="quiz-cat" data-cat="">ВСЕ</button>');
        for (i = 0; i < GROUPS.length; i++) {
            t = GROUPS[i];
            h.push('<button type="button" class="h2q-cat' + (q.cat === t.id ? " on" : "") + '" data-act="quiz-cat" data-cat="' + esc(t.id) + '">' + esc(t.label) + '</button>');
        }
        h.push('</div>');
        if (q.syms.length) {
            h.push('<div class="h2q-sub">ВЫБРАНО · ' + q.syms.length + '</div>');
            h.push('<div class="h2q-chips">');
            for (i = 0; i < q.syms.length; i++) {
                s = SYM_BY_ID[q.syms[i]];
                if (!s) continue;
                h.push('<button type="button" class="h2q-chip on' + (s.danger ? " dng" : "") + '" data-act="qsym-off" data-sid="' + esc(s.id) + '">' + esc(s.name) + ' ×</button>');
            }
            h.push('</div>');
        }
        h.push('<div class="h2q-sub">СИМПТОМЫ · ' + list.length + '</div>');
        if (!shown.length) {
            h.push('<div class="h2q-empty">Ничего не нашлось. Попробуйте другое слово или сбросьте категорию.</div>');
        } else {
            h.push('<div class="h2q-syms">');
            for (i = 0; i < shown.length; i++) {
                s = shown[i];
                h.push('<button type="button" class="h2q-sym' + (selected[s.id] ? " on" : "") + (s.danger ? " dng" : "") + '" data-act="qsym-toggle" data-sid="' + esc(s.id) + '" aria-pressed="' + (selected[s.id] ? "true" : "false") + '">' + esc(s.name) + '</button>');
            }
            h.push('</div>');
            if (list.length > shown.length) {
                h.push('<button type="button" class="h2q-more" data-act="quiz-more">ПОКАЗАТЬ ЕЩЁ · осталось ' + (list.length - shown.length) + '</button>');
            }
        }
        h.push('<div class="h2q-beginrow">');
        h.push('<button type="button" class="h2-btn h2-btn-main g h2q-begin" data-act="quiz-begin"' + (q.syms.length ? "" : " disabled") + '>РАЗОБРАТЬСЯ' + (q.syms.length ? " · " + q.syms.length : "") + '</button>');
        h.push('</div>');
        if (exams.length) {
            h.push('<div class="h2q-stats">');
            h.push('<div class="h2q-stat"><b>' + exams.length + '</b><span>РАЗБОРОВ</span></div>');
            h.push('<div class="h2q-stat"><b>' + esc(stats.top ? stats.top : "—") + '</b><span>ЧАЩЕ ВСЕГО</span></div>');
            h.push('<div class="h2q-stat"><b>' + esc(stats.last ? fmtDay(stats.last) : "—") + '</b><span>ПОСЛЕДНИЙ</span></div>');
            h.push('</div>');
            h.push('<button type="button" class="h2q-link" data-act="htab" data-tab="HISTORY">ИСТОРИЯ РАЗБОРОВ →</button>');
        }
        h.push('</div>');
        h.push(disclaimerHtml());
        return h.join("");
    }

    function quizQuestionHtml(st, q) {
        var path = svPath(q.syms, q.answers), step = Math.min(q.step, path.length - 1);
        var cur = path[step], h = [], i, o, total = path.length;
        h.push('<div class="h2-card h2q-pane">');
        h.push('<div class="h2q-top"><span class="h2q-topic">РАЗБОР СИМПТОМОВ</span>' +
            '<span class="h2q-step">вопрос ' + (step + 1) + ' из ' + total + '</span></div>');
        h.push(quizProgressHtml(step, total));
        h.push('<div class="h2q-pickline">' + esc(svSymNameList(q.syms).slice(0, 5).join(" · ")) + (q.syms.length > 5 ? " · +" + (q.syms.length - 5) : "") + '</div>');
        h.push('<div class="h2q-q">' + esc(cur.q) + '</div>');
        h.push('<div class="h2q-opts' + (cur.scale ? " h2q-scale" : "") + '">');
        for (i = 0; i < cur.o.length; i++) {
            o = cur.o[i];
            h.push('<button type="button" class="h2q-opt' + (cur.scale ? " sc" : "") + '" data-act="quiz-answer" data-q="' + esc(cur.id) + '" data-v="' + esc(o[0]) + '">' +
                '<span>' + esc(o[1]) + '</span>' + (cur.scale ? '' : '<span class="a">→</span>') + '</button>');
        }
        h.push('</div>');
        h.push('<div class="h2q-foot">');
        h.push('<button type="button" class="h2q-back" data-act="quiz-back">← НАЗАД</button>');
        h.push('<span class="h2-micro">ОДИН ВАРИАНТ</span>');
        h.push('</div>');
        h.push('</div>');
        h.push(disclaimerHtml());
        return h.join("");
    }

    function svDirHtml(d) {
        var h = [], conf = Math.round(num(d.conf, 0) || 0);
        h.push('<div class="h2q-dir">');
        h.push('<div class="h2q-dir-h"><span class="h2q-dir-t">' + esc(d.title) + '</span><span class="h2q-dir-spec">' + esc(d.spec || "") + '</span></div>');
        if (conf > 0) {
            h.push('<div class="h2q-conf" aria-hidden="true"><i style="width:' + Math.max(6, Math.min(100, conf)) + '%"></i></div>');
            h.push('<div class="h2q-confrow"><span>СОВПАДЕНИЕ С ОТВЕТАМИ</span><b>' + conf + '%</b></div>');
        }
        if (d.because) h.push('<div class="h2q-lbl">ПОЧЕМУ ТАК</div><div class="h2q-txt">' + esc(d.because) + '</div>');
        if (d.note) h.push('<div class="h2q-txt dim">' + esc(d.note) + '</div>');
        if (d.now) h.push('<div class="h2q-lbl">СЕЙЧАС</div><div class="h2q-txt">' + esc(d.now) + '</div>');
        if (d.when) h.push('<div class="h2q-lbl">КОГДА К ВРАЧУ</div><div class="h2q-txt">' + esc(d.when) + '</div>');
        h.push('</div>');
        return h.join("");
    }

    function svFlagHtml(f) {
        var cls = f.level === "call" ? "h2q-flag call" : (f.level === "soon" ? "h2q-flag soon" : "h2q-flag");
        return '<div class="' + cls + '"><b>' + esc(f.title) + '.</b> ' + esc(f.why) + '</div>';
    }

    function svDynHtml(st, q) {
        var prev = svHistoryFor(st, q.syms, true), h = [], i, p;
        var curTrend = q.result && q.result.trend ? q.result.trend : "";
        h.push('<div class="h2q-dyn">');
        h.push('<div class="h2q-lbl">ДИНАМИКА ПО ДНЯМ</div>');
        if (curTrend) h.push('<div class="h2q-dyn-now">Сегодня: <b>' + esc(svTrendLabel(curTrend)) + '</b>' + (q.result.intensity ? ' · сила ' + q.result.intensity + '/10' : '') + '</div>');
        if (!prev.length) {
            h.push('<div class="h2q-txt dim">Это первый разбор с такими симптомами. В следующий раз здесь появится сравнение: стало лучше, хуже или так же.</div>');
        } else {
            h.push('<div class="h2q-dyn-list">');
            for (i = 0; i < prev.length; i++) {
                p = prev[i];
                h.push('<div class="h2q-dyn-row"><span>' + esc(fmtDay(p.date)) + '</span><b>' + esc(svTrendLabel(p.trend) || "без оценки") + '</b>' +
                    '<i>' + (p.intensity ? 'сила ' + p.intensity + '/10' : '') + '</i></div>');
            }
            h.push('</div>');
        }
        h.push('</div>');
        return h.join("");
    }

    /* Диагнозы (вероятные состояния) в «Состоянии» по умолчанию скрыты.
       Настройка хранится в state.modules.health2.hideDiagnoses; читаем и
       пишем её точечно, чтобы не затереть остальные данные health2. */
    function h2DiagHidden() {
        try {
            var r = readRoot();
            var h2 = r && r.modules && r.modules.health2;
            return !(h2 && h2.hideDiagnoses === false);
        } catch (e) { return true; }
    }

    function h2DiagSetHidden(hide) {
        try {
            var r = readRoot();
            if (!r) return;
            if (!r.modules || typeof r.modules !== "object") r.modules = {};
            if (!r.modules.health2 || typeof r.modules.health2 !== "object") r.modules.health2 = {};
            r.modules.health2.hideDiagnoses = !!hide;
            try {
                if (typeof window.saveState === "function") window.saveState();
            } catch (eSave) { /* хранилище недоступно — настройка живёт до перезагрузки */ }
        } catch (e) { /* настройка не критична для экрана */ }
    }

    /* Компактная строка-переключатель вместо карточек диагнозов. Когда
       диагнозы скрыты, в разметку не попадает ни один текст состояния. */
    function h2DiagToggleHtml(hidden, count) {
        var eye = hidden
            ? '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.6" stroke="currentColor" stroke-width="1.6"/></svg>'
            : '<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 3l18 18M10.6 6c.5-.1.9-.1 1.4-.1 6 0 9.5 6.1 9.5 6.1a17 17 0 0 1-3 3.8M6.4 7.2C4 8.9 2.5 12 2.5 12S6 18.5 12 18.5c1.6 0 3-.4 4.2-1M9.9 9.9a3 3 0 0 0 4.2 4.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        return '<button type="button" class="h2q-diag-toggle' + (hidden ? '' : ' is-open') + '" data-act="diag-toggle" aria-expanded="' + (hidden ? 'false' : 'true') + '">' +
            '<span class="h2q-diag-ico">' + eye + '</span>' +
            '<span class="h2q-diag-txt"><b>' + (hidden ? 'Показать диагнозы' : 'Скрыть диагнозы') + '</b>' +
                '<i>' + (hidden ? 'Скрыто' : 'Показано') + (count ? ' · ' + count + ' ' + pluralRu(count, 'состояние', 'состояния', 'состояний') : '') + '</i></span>' +
            '<span class="h2q-diag-arr" aria-hidden="true">' + (hidden ? '↓' : '↑') + '</span>' +
            '</button>';
    }

    function quizResultHtml(st, q) {
        var res = q.result || {}, dirs = arrOf(res.directions), flags = arrOf(res.flags), h = [], i;
        var urgent = [], later = [];
        for (i = 0; i < flags.length; i++) {
            if (flags[i].level === "call" || flags[i].level === "soon") urgent.push(flags[i]);
            else later.push(flags[i]);
        }
        var physical = arrOf(res.physical), mental = arrOf(res.mental);
        if (!physical.length && !mental.length) {
            for (i = 0; i < dirs.length; i++) {
                if (dirs[i].grp === "mental") mental.push(dirs[i]); else physical.push(dirs[i]);
            }
        }
        h.push('<div class="h2q-result h2q-pane">');
        if (res.selfHarm) h.push(selfHarmHtml());
        if (urgent.length) {
            var hasCall = false;
            for (i = 0; i < urgent.length; i++) if (urgent[i].level === "call") hasCall = true;
            h.push('<div class="h2q-urgent">');
            h.push('<div class="h2q-urgent-t">' + (hasCall ? "СРОЧНО К ВРАЧУ" : "НУЖЕН ВРАЧ СЕГОДНЯ") + '</div>');
            h.push('<div class="h2q-hint">Это не «подождать до утра». Ниже — почему.</div>');
            for (i = 0; i < urgent.length; i++) h.push(svFlagHtml(urgent[i]));
            h.push('<div class="h2q-urgent-row"><b>112</b><span>Скорая. Не едьте за рулём сами.</span></div>');
            h.push('<button type="button" class="h2-btn h2-btn-dangerline g" data-act="show-emergency">ЭКСТРЕННЫЙ ЭКРАН</button>');
            h.push('</div>');
        }
        if (later.length) {
            h.push('<div class="h2q-card-warn">');
            h.push('<div class="h2q-lbl">К ВРАЧУ В БЛИЖАЙШИЕ ДНИ</div>');
            for (i = 0; i < later.length; i++) h.push(svFlagHtml(later[i]));
            h.push('</div>');
        }
        h.push('<div class="h2-card">');
        h.push('<div class="h2q-reshead">Вероятные состояния</div>');
        h.push('<div class="h2q-ressub">РАЗБОР СИМПТОМОВ · ' + esc(fmtDay(todayStr())) + ' · сила ' + (num(res.intensity, 0) || (num(q.answers && q.answers.intensity, 0) || "—")) + '/10</div>');
        h.push('<div class="h2q-hint">По вашим ответам видно, какие состояния вероятнее и к какому врачу идти. Процент — совпадение с базой, а не диагноз.</div>');
        var diagHidden = h2DiagHidden();
        var diagCount = physical.length + mental.length;
        if (diagHidden) {
            /* Скрыто по умолчанию: только деликатный переключатель и число. */
            h.push(h2DiagToggleHtml(true, diagCount));
        } else {
            if (physical.length) {
                h.push('<div class="h2q-lbl">ВОЗМОЖНЫЕ ФИЗИЧЕСКИЕ ПРИЧИНЫ</div>');
                for (i = 0; i < physical.length; i++) h.push(svDirHtml(physical[i]));
            }
            if (mental.length) {
                h.push('<div class="h2q-lbl">ВОЗМОЖНЫЕ ПСИХОЛОГИЧЕСКИЕ ПРИЧИНЫ</div>');
                for (i = 0; i < mental.length; i++) h.push(svDirHtml(mental[i]));
            }
            h.push(h2DiagToggleHtml(false, diagCount));
        }
        h.push(svDynHtml(st, q));
        h.push('<div class="h2-row" style="margin-top:10px;">');
        h.push('<button type="button" class="h2-btn h2-btn-main g" data-act="quiz-restart" data-topic="">ПРОЙТИ ЗАНОВО</button>');
        h.push('<button type="button" class="h2-btn h2-btn-ghost g" data-act="quiz-topics">ДРУГАЯ ТЕМА</button>');
        h.push('</div>');
        h.push('<button type="button" class="h2q-link" data-act="htab" data-tab="HISTORY">ОТКРЫТЬ ИСТОРИЮ РАЗБОРОВ →</button>');
        h.push('<div class="h2-note">Разбор сохранён в историю. Ответы можно посмотреть позже.</div>');
        h.push('</div>');
        h.push(disclaimerHtml());
        h.push('</div>');
        return h.join("");
    }

    function stateTabHtml(st) {
        var q = svUi();
        if (q.mode === "res" && q.result) return quizResultHtml(st, q);
        if (q.mode === "q" && q.syms.length) return quizQuestionHtml(st, q);
        return quizStartHtml(st);
    }

    /* --- метаданные симптомов: описание, уточнения, красные флаги, причины --- */
    var SYM_INFO = {};
    var GROUP_DESC = {
        temp: "Температура и лихорадка: важны высота, длительность и как переносится. Уточняем термометрию и сопутствующие симптомы.",
        head: "Головная боль: уточняем характер, сторону, провокаторы и неврологические признаки.",
        neuro: "Неврология: важны слабость, онемение, речь, равновесие и внезапность появления.",
        resp: "Дыхание: уточняем кашель, мокроту, одышку, свист и боль в груди.",
        cardio: "Сердце и сосуды: уточняем характер боли, пульс, давление и отёки.",
        gi: "Живот и пищеварение: важны локализация, связь с едой, стул, рвота и желтизна.",
        uro: "Мочеполовая система: уточняем боль, частоту, цвет мочи и температуру.",
        skel: "Опорно-двигательная система: важны локализация, травма, онемение и скованность.",
        skin: "Кожа: уточняем вид сыпи, локализацию, скорость распространения и температуру.",
        energy: "Силы и обмен: уточняем сон, вес, аппетит, жажду и настроение.",
        sleep: "Сон: уточняем засыпание, пробуждения, храп и дневную сонливость.",
        mood: "Настроение: важны длительность, потеря интереса, мысли о себе и суицидальные мысли.",
        anx: "Тревога: уточняем частоту, телесные симптомы, избегание и мысли о вреде себе.",
        emo: "Эмоции и мышление: уточняем туман, память, голоса и изменения поведения.",
        eat: "Еда: уточняем переедания, ограничения, рвоту и отношение к весу.",
        ent: "ЛОР: уточняем ухо, горло, пазухи, слух и глотание.",
        eye: "Глаза: важны боль, покраснение, вспышки, мушки и изменение зрения.",
        dental: "Зубы и рот: уточняем боль, дёсны, язвочки и запах.",
        allergy: "Аллергия: уточняем триггер, отёк лица/горла и реакцию глаз.",
        endo: "Гормоны и обмен: уточняем вес, шею, голод, жару/холод и сахар.",
        repro: "Репродуктивное здоровье: уточняем цикл, выделения, беременность и грудь.",
        blood: "Кровь и лимфоузлы: важны лимфоузлы, синяки, бледность и отёк ноги.",
        infect: "Инфекции: уточняем контакты, раны, поездки, укусы и антибиотики."
    };

    function svBuildInfo() {
        if (SYMPTOMS.length) svDropUnknownSx();
        var i, s, k, c, rel, asks, pack, j, flag, out = {};
        for (i = 0; i < SYMPTOMS.length; i++) {
            s = SYMPTOMS[i];
            rel = [];
            for (c = 0; c < SV_COND.length; c++) {
                if (SV_COND[c].sx && SV_COND[c].sx[s.id] && rel.length < 5) rel.push(SV_COND[c].name);
            }
            asks = [];
            for (j = 0; j < SV_PACKS.length; j++) {
                if (SV_PACKS[j].g !== s.group) continue;
                for (k = 0; k < SV_PACKS[j].qs.length && asks.length < 3; k++) asks.push(SV_PACKS[j].qs[k].q);
            }
            flag = s.danger ? "Красный флаг: при этом симптоме нужен врач, а при ухудшении — скорая (112)." :
                "Если симптом усиливается, держится дольше 2–3 дней или появляются новые — обратитесь к врачу.";
            out[s.id] = {
                id: s.id, name: s.name, cat: GROUP_LABEL[s.group] || "", group: s.group, sys: s.sys, danger: !!s.danger,
                desc: (GROUP_DESC[s.group] || ("Симптом из группы «" + (GROUP_LABEL[s.group] || s.group) + "».")) + " Симптом: «" + s.name + "».",
                asks: asks,
                flags: [flag],
                related: rel
            };
        }
        SYM_INFO = out;
        return out;
    }

    window.HealthSurvey = {
        version: SV_VERSION,
        SYMPTOMS: SYMPTOMS,
        CONDITIONS: SV_COND,
        BASE_QUESTIONS: SV_BASE,
        PACKS: SV_PACKS,
        MAX_SYMS: SV_MAX_SYMS,
        MAX_PACK_QUESTIONS: SV_MAX_PACK_Q,
        info: function (id) {
            if (!SYM_INFO[id] && SYMPTOMS.length) svBuildInfo();
            return SYM_INFO[id] || null;
        },
        describe: function () { return { symptoms: SYMPTOMS.length, conditions: SV_COND.length, groups: GROUPS.length, version: SV_VERSION }; },
        questions: function (syms, ans) { return svPath(syms, ans); },
        flags: function (syms, ans) { return svFlags(svSymSet(syms), ans || {}); },
        analyze: function (syms, ans) { return svAnalyze(syms, ans || {}); },
        history: function (syms, st) { return svHistoryFor(st || getState(), syms || [], false); }
    };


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
                var syL = arrOf(ex.syms), nsL = [];
                for (j = 0; j < syL.length && j < 10; j++) nsL.push(symName(syL[j]));
                if (nsL.length) {
                    h.push('<div class="h2q-lbl">СИМПТОМЫ</div>');
                    h.push('<div class="h2q-exam-syms">' + esc(nsL.join(" · ")) + (syL.length > 10 ? " · +" + (syL.length - 10) : "") + '</div>');
                }
                if (ex.trend) {
                    h.push('<div class="h2q-exam-trend">Динамика: <b>' + esc(svTrendLabel(ex.trend)) + '</b>' +
                        (ex.intensity ? ' · сила ' + ex.intensity + '/10' : '') + '</div>');
                }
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
        h.push(h2SectionHead(htab));
        if (htab === H2_SUBTAB.SLEEP) h.push(sleepTabHtml(st));
        else if (htab === H2_SUBTAB.STATE) h.push(stateTabHtml(st));
        else if (htab === H2_SUBTAB.HISTORY) h.push(historyTabHtml(st));
        else if (htab === H2_SUBTAB.NUTRITION) h.push(nutritionTabHtml(st));
        else if (htab === H2_SUBTAB.WATER) h.push(waterTabHtml(st));
        else if (htab === H2_SUBTAB.STEPS) h.push(stepsTabHtml(st));
        else if (htab === H2_SUBTAB.PRESSURE) { /* живая форма давления и пульса — ниже */ }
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
            var t = numOrNull(tempRaw);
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
            if (act === "wlogadd") {
                addWeightLog();
                return;
            }
            if (act === "wlogdel") {
                removeWeightLog(attr(t, "data-d"));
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
            if (act === "quiz-begin") { quizBegin(); return; }
            if (act === "qsym-toggle") { quizToggleSym(attr(t, "data-sid")); return; }
            if (act === "qsym-off") { quizSymOff(attr(t, "data-sid")); return; }
            if (act === "quiz-cat") { quizCat(attr(t, "data-cat")); return; }
            if (act === "quiz-more") { quizMore(); return; }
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
            if (act === "diag-toggle") {
                h2DiagSetHidden(!h2DiagHidden());
                click(500);
                DOM.lastHtml = "";
                render();
                return;
            }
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
        var oldP = normProfile(m.profile);
        var p = normProfile(m.profile);
        var drv = UI.profDraft || {}, dk;
        /* Проверяем только те поля, которые пользователь реально менял:
           пустое поле — это «не указано», а не ошибка. */
        var limits = {
            weight: [20, 350, "ВЕС: ОТ 20 ДО 350 КГ"],
            height: [50, 260, "РОСТ: ОТ 50 ДО 260 СМ"],
            age: [1, 120, "ВОЗРАСТ: ОТ 1 ДО 120 ЛЕТ"],
            temp: [30, 45, "ТЕМПЕРАТУРА: ОТ 30 ДО 45 °C"],
            weightGoal: [20, 350, "ЦЕЛЬ: ОТ 20 ДО 350 КГ"]
        };
        for (dk in limits) {
            if (!Object.prototype.hasOwnProperty.call(limits, dk)) continue;
            if (!Object.prototype.hasOwnProperty.call(drv, dk)) continue;
            var raw = String(drv[dk] == null ? "" : drv[dk]).trim();
            if (raw === "") continue;
            var vv = numOrNull(raw);
            if (vv === null || vv < limits[dk][0] || vv > limits[dk][1]) { toast(limits[dk][2]); return; }
        }
        for (dk in limits) {
            if (!Object.prototype.hasOwnProperty.call(limits, dk)) continue;
            if (!Object.prototype.hasOwnProperty.call(drv, dk)) continue;
            p[dk] = drv[dk] === "" || drv[dk] == null ? "" : num(drv[dk], "");
        }
        p = normProfile(p);
        /* Ведём историю веса: сохранение с изменённым весом (или первый вес
           при пустом журнале) добавляет замер на сегодня. */
        if (p.weight !== "" && (String(oldP.weight) !== String(p.weight) || !p.weightLog.length)) {
            var kgNow = numOrNull(p.weight);
            if (kgNow !== null) {
                var wl = p.weightLog.slice(), td = todayStr(), wi, wHit = false;
                for (wi = 0; wi < wl.length; wi++) {
                    if (wl[wi].d === td) { wl[wi] = { d: td, kg: Math.round(kgNow * 10) / 10 }; wHit = true; }
                }
                if (!wHit) wl.push({ d: td, kg: Math.round(kgNow * 10) / 10 });
                wl.sort(function (a, b) { return a.d < b.d ? -1 : (a.d > b.d ? 1 : 0); });
                p.weightLog = wl;
                p = normProfile(p);
            }
        }
        UI.profDraft = {};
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

    function onPanelInput(ev) {
        var el = ev && (ev.target || ev.srcElement);
        if (!el || !el.getAttribute) return;
        var v = el.value == null ? "" : String(el.value);
        var kbKey = el.getAttribute("data-kbin");
        if (kbKey === "memo") { KB_UI.memo = txt(v, MAX_MEMO); return; }
        var hKey = el.getAttribute("data-hin");
        if (hKey) {
            if (hKey === "qsym") {
                var qIn = svUi();
                qIn.search = txt(v, 40);
                qIn.limit = SV_MAX_LIMIT;
                renderQuizKeepFocus();
                return;
            }
            if (hKey === "from" || hKey === "to") {
                UI.hist[hKey] = DATE_RE.test(v) ? v : "";
                DOM.lastHtml = "";
                render();
                return;
            }
            /* Поля профиля. Раньше этот случай перехватывался веткой steps
               и безусловным return ниже: UI.profDraft оставался пустым,
               поэтому «СОХРАНИТЬ» записывал старые значения. */
            if (hKey === "weight" || hKey === "height" || hKey === "age" || hKey === "temp" || hKey === "weightGoal") {
                UI.profDraft = UI.profDraft || {};
                UI.profDraft[hKey] = txt(v, 10);
                if (hKey === "weight" || hKey === "height") refreshBmiPreview();
                return;
            }
            /* Форма записи замера: черновик живёт в UI.wlog, состояние
               меняется только по кнопке «ЗАПИСАТЬ ВЕС». */
            if (hKey === "wlog") {
                UI.wlog = UI.wlog || { kg: "", d: "" };
                UI.wlog.kg = txt(v, 10);
                return;
            }
            if (hKey === "wlogdate") {
                UI.wlog = UI.wlog || { kg: "", d: "" };
                UI.wlog.d = DATE_RE.test(v) ? v : "";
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
        /* Ручной ввод шагов: значение уже сохранено в onPanelInput.
           После потери фокуса/Enter перерисовываем кольцо и статистику. */
        if (el.getAttribute("data-hin") === "steps") {
            DOM.lastHtml = "";
            render();
            return;
        }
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

    var H2_SUBTAB = {
        DATA: "DATA", NUTRITION: "NUTRITION", WATER: "WATER", STEPS: "STEPS",
        SLEEP: "SLEEP", PRESSURE: "PRESSURE", STATE: "STATE", HISTORY: "HISTORY"
    };
    var H2_SUBTAB_SLOT = {
        DATA: "data", NUTRITION: "nutrition", WATER: "water", STEPS: "steps",
        SLEEP: "sleep", PRESSURE: "pressure", STATE: "state", HISTORY: "history"
    };

    function h2SubNormalize(v) {
        var s = String(v == null ? "" : v).toUpperCase().trim();
        if (Object.prototype.hasOwnProperty.call(H2_SUBTAB, s) && typeof H2_SUBTAB[s] === "string") return s;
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
            /* Отметка настроения и её статистика (панель mood.js) живут в
               «Состоянии», а не в «Данных». Ключи состояния mood.js при этом
               не меняются — мы лишь показываем панель на другой подвкладке. */
            if (el.id === "mood-panel") slot = "state";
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

    /* Тип живого блока index.html по содержимому: так восемь разделов
       раскладываются по реальным слотам и карточкам без переноса DOM. */
    function h2XKind(el) {
        if (!el) return "";
        try {
            var id = el.id || "";
            var slot = el.getAttribute ? String(el.getAttribute("data-h2tab-slot") || "") : "";
            function has(sel) { return !!(el.querySelector && el.querySelector(sel)); }
            if (id === "hardware-health-slot" || (el.classList && el.classList.contains("hw-slot"))) return "hw";
            if (id === "mood-panel") return "mood";
            if (slot === "sleep") return (has("#bp-sys") || has("#bp-dashboard") || has("#bp-count")) ? "bp" : "sleepform";
            if (slot === "data") {
                if (has("#calories-panel")) return "cal";
                if (has(".h2-lung") || has("#lung-test") || id === "h2-data-host") return "lung";
            }
            if (slot === "history") return "hist";
        } catch (e) { /* разметка старой версии — блок просто не трогаем */ }
        return "";
    }

    /* Показывает блоки активного раздела и прячет остальные. Восемь разделов
       используют живые слоты/карточки index.html и разметку нашей панели. */
    function h2ApplyLive(sec, tab) {
        if (!sec) return 0;
        if (!h2ClaimVisibility()) return 0;
        var v = h2SubNormalize(tab) || H2_SUBTAB.DATA;
        /* Метка активного раздела на самом экране: по ней работает CSS и её
           переживает перерисовка детей #view-health. */
        try { sec.setAttribute("data-h2-subtab", v); } catch (eMark) { /* не критично */ }
        var kids = sec.children || [], shown = 0, i, el, kind, show;
        for (i = 0; i < kids.length; i++) {
            el = kids[i];
            if (!el || el.id === "health2-panel") continue;
            kind = h2XKind(el);
            if (!kind) continue;
            try { el.setAttribute("data-h2x", kind); } catch (eAttr) { /* не критично */ }
            show = false;
            if (v === H2_SUBTAB.NUTRITION && kind === "cal") show = true;
            else if (v === H2_SUBTAB.SLEEP && (kind === "sleepform" || kind === "hw")) show = true;
            else if (v === H2_SUBTAB.PRESSURE && (kind === "bp" || kind === "hw")) show = true;
            else if (v === H2_SUBTAB.STEPS && kind === "hw") show = true;
            else if (v === H2_SUBTAB.STATE && (kind === "lung" || kind === "mood")) show = true;
            else if (v === H2_SUBTAB.HISTORY && kind === "hist") show = true;
            if (show) { h2ShowBlock(el); shown++; } else h2HideBlock(el);
        }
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
        var v = h2SubNormalize(tab) || H2_SUBTAB.DATA;
        h2SetUiTab(v);
        v = h2SetSubtab(v);
        h2ApplyLive(byId("view-health"), v);
        return v;
    }

    /* Совместимость с внешними модулями (calories.onHealthEnter зовёт
       _live.go("DATA") при каждом входе на экран «Здоровье», чтобы обновить
       живые слоты). Это не должно сбрасывать раздел, выбранный человеком:
       go("DATA") оставляет сохранённый активный раздел, а явный выбор —
       новая функция _live.select или обычные клики по плиткам. */
    function h2LiveGoCompat(tab) {
        var v = h2SubNormalize(tab) || H2_SUBTAB.DATA;
        if (v === H2_SUBTAB.DATA) {
            var r = h2SubRoot(), mods = objOf(r.modules), m = objOf(mods.health2);
            var saved = h2SubNormalize(m.subtab) || h2SubNormalize(m.uiTab) || h2SubNormalize(UI.subtab);
            if (saved) {
                h2ApplyLive(byId("view-health"), saved);
                return saved;
            }
        }
        return h2GoTab(v);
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
            ".h2-kb1 .h2-groups,.h2-kb1 .h2-kb-syms{display:none!important}" +
            ".h2-kbinner.on{display:block}" +
            ".h2-legacy{position:absolute;left:-9999px;top:0;width:1px;height:1px;overflow:hidden}" +
            /* Восемь разделов: каждый живой блок index.html получает data-h2x
               (тип слота) от h2ApplyLive, а видимость решает активный раздел
               data-h2-subtab на #view-health. :target перебиваем !important. */
            "#view-health[data-h2-subtab] > [data-h2x]{display:none!important}" +
            "#view-health[data-h2-subtab=\"DATA\"] > [data-h2x=\"lung\"]{display:block!important}" +
            "#view-health[data-h2-subtab=\"NUTRITION\"] > [data-h2x=\"cal\"]," +
            "#view-health[data-h2-subtab=\"SLEEP\"] > [data-h2x=\"sleepform\"]," +
            "#view-health[data-h2-subtab=\"PRESSURE\"] > [data-h2x=\"bp\"]," +
            "#view-health[data-h2-subtab=\"STATE\"] > [data-h2x=\"lung\"]," +
            "#view-health[data-h2-subtab=\"HISTORY\"] > [data-h2x=\"hist\"]," +
            "#view-health[data-h2-subtab=\"SLEEP\"] > [data-h2x=\"hw\"]," +
            "#view-health[data-h2-subtab=\"PRESSURE\"] > [data-h2x=\"hw\"]," +
            "#view-health[data-h2-subtab=\"STEPS\"] > [data-h2x=\"hw\"]{display:block!important}" +
            /* Карточки аппаратного слота — только на своей вкладке:
               трекер сна и будильник — «Сон и будильник», пульс по камере —
               «Давление», Health Connect — «Шаги и статистика». */
            "#view-health > .hw-slot #slp-card,#view-health > .hw-slot #ppg-card,#view-health > .hw-slot #hc-card{display:none!important}" +
            "#view-health[data-h2-subtab=\"SLEEP\"] > .hw-slot #slp-card{display:block!important}" +
            "#view-health[data-h2-subtab=\"PRESSURE\"] > .hw-slot #ppg-card{display:block!important}" +
            "#view-health[data-h2-subtab=\"STEPS\"] > .hw-slot #hc-card{display:block!important}" +
            /* Дневник питания — внутри раздела «Питание». */
            "#view-health[data-h2-subtab=\"NUTRITION\"] #calories-panel .cal-banner," +
            "#view-health[data-h2-subtab=\"NUTRITION\"] #calories-panel .cal-watertile," +
            "#view-health[data-h2-subtab=\"NUTRITION\"] #calories-panel .cal-watersummary{display:none!important}";
    }


    /* ============================================================
       ТЕМА «ЗДОРОВЬЕ» В СТИЛЕ «ЭНЕРГИИ»
       Глубокие градиентные карточки, мягкие тени, янтарные акценты,
       SVG-плитки, сегментированные вкладки с активным свечением.
       Селекторы с #view-health #health2-panel / #mood-panel перебивают
       общие правила ui_screens.js и старую тему kbCss (там, где нужно,
       с !important — .h2-head/.h2-privacy ui_screens скрывает).
       ============================================================ */
    function h2EnergyCss() {
        var MONO = 'var(--u2-mono,"JetBrains Mono",ui-monospace,Consolas,monospace)';
        var SANS = 'var(--u2-sans,"Segoe UI",system-ui,-apple-system,"Roboto",sans-serif)';
        var css = [
            /* --- токены и база --- */
            '#view-health{--h2-amber:var(--ink);--h2-hi:var(--ink);--h2-bright:var(--ink);--h2-dim:#35332d;--h2-text:#2c2822;--h2-mute:#6b6357;--h2-line:rgba(44,40,34,.085);--h2-ok:#486a53}',
            '#view-health #health2-panel,#view-health #mood-panel{font-family:' + SANS + ';color:var(--h2-text);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}',
            '#view-health #health2-panel *,#view-health #mood-panel *{box-sizing:border-box}',
            '@keyframes h2Rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}',
            '@keyframes h2Sheen{0%{transform:translateX(-130%) skewX(-18deg)}55%,100%{transform:translateX(260%) skewX(-18deg)}}',

            /* --- настроение: панель живёт только в «Состоянии» --- */
            '#view-health > #mood-panel{display:none!important;margin:0 0 14px}',
            '#view-health[data-h2-subtab="STATE"] > #mood-panel:not([hidden]){display:flex!important;flex-direction:column;gap:0;animation:h2Rise .55s cubic-bezier(.22,.61,.36,1) both}',
            '#view-health > #mood-panel > #mood-body{display:flex;flex-direction:column;gap:14px}',

            /* --- карточки: глубокий градиент, радиус 20, верхний блик --- */
            '#view-health #health2-panel .h2-card,#view-health #mood-panel .mood-card{position:relative;overflow:hidden;margin:0 0 14px;padding:18px 16px 16px;border-radius:20px;border:1px solid rgba(44,40,34,.085);background:radial-gradient(120% 90% at 100% 0,rgba(42,38,32,.075),transparent 55%),radial-gradient(90% 80% at 0 100%,rgba(42,38,32,.055),transparent 60%),linear-gradient(180deg,#f1ebe0 0%,#f1ebe0 100%);box-shadow:0 14px 34px rgba(248,244,235,.36),inset 0 1px 0 rgba(28,26,22,.035);color:var(--h2-text);animation:h2Rise .55s cubic-bezier(.22,.61,.36,1) both}',
            '#view-health #health2-panel .h2-card::before,#view-health #mood-panel .mood-card::before{content:"";position:absolute;left:18px;right:18px;top:0;height:1px;width:auto;bottom:auto;background:linear-gradient(90deg,transparent,rgba(42,38,32,.34),transparent);border:0;pointer-events:none}',
            '#view-health #health2-panel .h2-card .h2-card{padding:14px;border-radius:16px;background:linear-gradient(160deg,rgba(28,26,22,.032),rgba(28,26,22,.01));box-shadow:none;animation:none}',
            '#view-health #mood-panel .mood-card{margin:0}',

            /* --- шапка-хаб и сегментированные вкладки --- */
            '#view-health #health2-panel .h2-hub{padding:18px 16px 16px;background:radial-gradient(120% 95% at 100% 0,rgba(42,38,32,.11),transparent 55%),radial-gradient(80% 70% at 0 100%,rgba(42,38,32,.07),transparent 60%),linear-gradient(180deg,#f1ebe0 0%,#f1ebe0 100%)}',
            '#view-health #health2-panel .h2-hub .h2-head{margin-bottom:6px;flex-wrap:wrap}',
            '#view-health #health2-panel .h2-hub .h2-title{font-size:13px;letter-spacing:.16em;color:var(--h2-amber)}',
            '#view-health #health2-panel .h2-hub .h2-privacy{margin:0 0 14px;max-width:44ch}',
            '#view-health #health2-panel .h2-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:0}',
            '#view-health #health2-panel .h2-tab{position:relative;display:flex;flex-direction:column;align-items:flex-start;justify-content:flex-start;gap:4px;min-height:106px;padding:11px 11px;border-radius:16px;border:1px solid rgba(44,40,34,.07);background:linear-gradient(160deg,rgba(28,26,22,.038),rgba(28,26,22,.012));color:var(--h2-mute);font-family:inherit;text-align:left;cursor:pointer;overflow:hidden;transition:border-color .2s,background .2s,box-shadow .2s,transform .12s;-webkit-tap-highlight-color:transparent}',
            '#view-health #health2-panel .h2-tab:hover{border-color:rgba(42,38,32,.28);background:linear-gradient(160deg,rgba(42,38,32,.07),rgba(28,26,22,.015))}',
            '#view-health #health2-panel .h2-tab:active{transform:scale(.98)}',
            '#view-health #health2-panel .h2-tab:focus-visible{outline:2px solid rgba(42,38,32,.7);outline-offset:2px}',
            '#view-health #health2-panel .h2-tab svg{width:21px;height:21px;padding:7px;box-sizing:content-box;border-radius:11px;color:var(--ink);background:rgba(42,38,32,.09);border:1px solid rgba(42,38,32,.16);opacity:1;flex:none;margin-bottom:4px}',
            '#view-health #health2-panel .h2-tab-l{font-family:inherit;font-size:12.5px;font-weight:600;letter-spacing:.01em;line-height:1.3;color:#2c2822}',
            '#view-health #health2-panel .h2-tab-n{position:absolute;top:13px;right:12px;font-family:' + MONO + ';font-size:8px;font-weight:600;line-height:1;letter-spacing:.1em;color:rgba(107,99,87,.7)}',
            '#view-health #health2-panel .h2-tab-d{display:block;font-family:inherit;font-size:10.5px;line-height:1.4;margin-top:auto;max-width:22ch;color:var(--h2-mute)}',
            '#view-health #health2-panel .h2-tab.on{border-color:rgba(42,38,32,.42);background:radial-gradient(120% 100% at 100% 0,rgba(42,38,32,.18),transparent 60%),linear-gradient(160deg,rgba(42,38,32,.09),rgba(28,26,22,.02));box-shadow:0 0 0 1px rgba(42,38,32,.12),0 8px 24px rgba(42,38,32,.14),inset 0 1px 0 rgba(28,26,22,.06)}',
            '#view-health #health2-panel .h2-tab.on::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;background:linear-gradient(90deg,transparent,rgba(42,38,32,.85),transparent)}',
            '#view-health #health2-panel .h2-tab.on svg{color:var(--h2-hi);background:rgba(42,38,32,.16);border-color:rgba(42,38,32,.3);box-shadow:0 0 14px rgba(42,38,32,.18)}',
            '#view-health #health2-panel .h2-tab.on .h2-tab-n{color:var(--h2-amber)}',
            '#view-health #health2-panel .h2-tab.on .h2-tab-l{color:var(--ink)}',
            '#view-health #health2-panel .h2-tabpane{display:block}',

            /* --- заголовки, подписи, сноски --- */
            '#view-health #health2-panel .h2-head{display:flex!important;align-items:center;justify-content:space-between;gap:10px;margin:0 0 12px;flex-wrap:wrap}',
            '#view-health #health2-panel .h2-title{display:inline-flex;align-items:center;gap:8px;font-family:' + MONO + ';font-size:10px;font-weight:600;letter-spacing:.14em;text-transform:uppercase;color:var(--h2-amber);line-height:1.35}',
            '#view-health #health2-panel .h2-title::before{content:"";width:5px;height:5px;flex:none;border-radius:50%;background:var(--h2-amber);box-shadow:0 0 8px rgba(42,38,32,.85)}',
            '#view-health #health2-panel .h2-sub{font-family:' + MONO + ';font-size:9px;font-weight:500;letter-spacing:.08em;color:rgba(107,99,87,.85);text-transform:uppercase;white-space:nowrap}',
            '#view-health #health2-panel .h2-privacy{display:block!important;margin:0 0 14px;padding:0;border:0;background:none;font-family:inherit;font-size:11px;line-height:1.55;color:rgba(107,99,87,.85);text-align:left;letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2-micro{margin:14px 2px 6px;font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;line-height:1.4;color:rgba(107,99,87,.85)}',
            '#view-health #health2-panel .h2-note{font-family:inherit;font-size:11.5px;line-height:1.62;color:var(--h2-mute);margin-top:10px;letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2-why{margin-top:8px;font-family:inherit;font-size:11px;line-height:1.55;color:var(--h2-mute);letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2-tag,#view-health #health2-panel .h2-chip-k{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:999px;border:1px solid rgba(42,38,32,.2);background:rgba(42,38,32,.07);color:var(--h2-hi);font-family:' + MONO + ';font-size:8.5px;letter-spacing:.06em;text-transform:uppercase;line-height:1.3}',
            '#view-health #health2-panel .h2-empty,#view-health #health2-panel .h2w-empty,#view-health #health2-panel .h2q-empty{padding:20px 14px;border:1px dashed rgba(44,40,34,.13);border-radius:14px;background:rgba(28,26,22,.015);font-family:inherit;font-size:12px;line-height:1.6;color:var(--h2-mute);text-align:center;margin-top:10px;letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2-bars{display:inline-flex;gap:2px;margin-left:5px}',
            '#view-health #health2-panel .h2-bars i{display:inline-block;width:3px;height:8px;background:rgba(44,40,34,.16)}',
            '#view-health #health2-panel .h2-bars i.on{background:var(--ink);box-shadow:0 0 6px rgba(42,38,32,.5)}',
            '#view-health #health2-panel .h2-disc{margin-top:12px;padding:10px 12px;border-radius:13px;border:1px solid rgba(44,40,34,.055);background:rgba(28,26,22,.018);font-family:inherit;font-size:10.5px;line-height:1.55;color:rgba(107,99,87,.85);letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2-disc-t{font-family:' + MONO + ';font-size:8px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:rgba(107,99,87,.9);margin-bottom:3px}',
            '#view-health #health2-panel .h2-disc-w{font-size:10.5px;line-height:1.55;color:rgba(107,99,87,.8)}',
            '#view-health #health2-panel .h2-disc-inline{margin-top:8px;font-size:10px;line-height:1.55;color:rgba(107,99,87,.75)}',
            '#view-health #health2-panel .h2-problem{padding:15px 14px;border-radius:16px;border:1px solid rgba(42,38,32,.3);background:linear-gradient(160deg,rgba(42,38,32,.09),rgba(28,26,22,.012))}',
            '#view-health #health2-panel .h2-problem .h2-title{font-size:11px}',
            '#view-health #health2-panel .h2-problem .h2-sub{font-size:8.5px;line-height:1.5}',

            /* --- кнопки: золотая основная, стеклянная вторичная --- */
            '#view-health #health2-panel .h2-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:44px;padding:10px 14px;border-radius:13px;border:1px solid rgba(44,40,34,.12);background:linear-gradient(180deg,rgba(28,26,22,.05),rgba(28,26,22,.018));color:var(--h2-text);font-family:inherit;font-size:12px;font-weight:600;letter-spacing:.02em;line-height:1.25;text-transform:none;cursor:pointer;transition:background .18s,border-color .18s,transform .12s,box-shadow .18s;-webkit-tap-highlight-color:transparent}',
            '#view-health #health2-panel .h2-btn:hover{border-color:rgba(42,38,32,.32);background:linear-gradient(180deg,rgba(42,38,32,.1),rgba(42,38,32,.03));color:var(--ink)}',
            '#view-health #health2-panel .h2-btn:active{transform:scale(.975)}',
            '#view-health #health2-panel .h2-btn:focus-visible{outline:2px solid rgba(42,38,32,.7);outline-offset:2px}',
            '#view-health #health2-panel .h2-btn-main{overflow:hidden;border-color:rgba(42,38,32,.5);background:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 100%);color:#f1ebe0;font-weight:700;letter-spacing:.03em;box-shadow:0 8px 22px rgba(42,38,32,.22),inset 0 1px 0 rgba(28,26,22,.45)}',
            '#view-health #health2-panel .h2-btn-main::after{content:"";position:absolute;top:0;bottom:0;left:0;width:38%;background:linear-gradient(90deg,transparent,rgba(28,26,22,.35),transparent);transform:translateX(-130%) skewX(-18deg);animation:h2Sheen 4.4s ease-in-out infinite;pointer-events:none}',
            '#view-health #health2-panel .h2-btn-main:hover{border-color:rgba(42,38,32,.7);background:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 100%);color:#f1ebe0}',
            '#view-health #health2-panel .h2-btn-ghost{border-color:rgba(44,40,34,.09);background:rgba(28,26,22,.02);color:#6b6357;box-shadow:none}',
            '#view-health #health2-panel .h2-btn-ghost::after{display:none}',
            '#view-health #health2-panel .h2-btn-ghost:hover{border-color:rgba(42,38,32,.25);background:rgba(42,38,32,.06);color:var(--h2-hi)}',
            '#view-health #health2-panel .h2-btn-dangerline{border-color:rgba(42,38,32,.55);background:rgba(42,38,32,.08);color:var(--ink);box-shadow:none}',
            '#view-health #health2-panel .h2-btn-dangerline:hover{border-color:rgba(42,38,32,.8);background:rgba(42,38,32,.16);color:var(--ink)}',
            '#view-health #health2-panel .h2-btn[disabled],#view-health #health2-panel .h2-btn[aria-disabled="true"]{opacity:.42;cursor:default;box-shadow:none}',
            '#view-health #health2-panel .h2-row{display:flex;gap:8px;align-items:stretch}',
            '#view-health #health2-panel .h2-row .h2-btn{flex:1 1 0;min-width:0}',
            '#view-health #health2-panel .h2-row-wrap{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}',
            '#view-health #health2-panel .h2-groups{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '#view-health #health2-panel .h2-grp{display:inline-flex;align-items:center;justify-content:center;min-height:32px;padding:6px 11px;border-radius:999px;border:1px solid rgba(44,40,34,.09);background:rgba(28,26,22,.022);color:var(--h2-mute);font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;cursor:pointer;transition:border-color .18s,background .18s,color .18s,box-shadow .18s}',
            '#view-health #health2-panel .h2-grp:hover{border-color:rgba(42,38,32,.28);color:var(--h2-text)}',
            '#view-health #health2-panel .h2-grp.on{border-color:rgba(42,38,32,.45);background:rgba(42,38,32,.12);color:var(--h2-hi);box-shadow:0 0 14px rgba(42,38,32,.1)}',

            /* --- поля ввода --- */
            '#view-health #health2-panel .h2-fld{display:flex;flex-direction:column;gap:6px;margin-top:10px;min-width:0;font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--h2-mute)}',
            '#view-health #health2-panel .h2-fld>span{display:block;margin:0;font-size:8.5px;letter-spacing:.1em;color:var(--h2-mute)}',
            '#view-health #health2-panel .h2-input{width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid rgba(44,40,34,.11);background:rgba(248,244,235,.55);color:var(--h2-text);font-family:' + SANS + ';font-size:13.5px;font-weight:500;letter-spacing:0;text-transform:none;line-height:1.35;outline:none;color-scheme:dark;transition:border-color .18s,box-shadow .18s,background .18s}',
            '#view-health #health2-panel .h2-input:focus{border-color:rgba(42,38,32,.65);background:rgba(248,244,235,.75);box-shadow:0 0 0 3px rgba(42,38,32,.12)}',
            '#view-health #health2-panel .h2-input::placeholder{color:rgba(107,99,87,.55)}',
            '#view-health #health2-panel .h2-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}',
            '#view-health #health2-panel .h2-grid2 .h2-fld{margin-top:0}'
        ];
        css.push(
            /* --- «Данные»: профиль тела --- */
            '#view-health #health2-panel .h2w-head{display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:24px;margin:0 0 4px}',
            '#view-health #health2-panel .h2w-title{display:inline-flex;align-items:center;gap:9px;font-family:' + MONO + ';font-size:10px;font-weight:600;letter-spacing:.14em;color:var(--h2-amber);text-transform:uppercase;white-space:nowrap}',
            '#view-health #health2-panel .h2w-title svg{width:18px;height:18px;padding:7px;box-sizing:content-box;border-radius:11px;border:1px solid rgba(42,38,32,.16);background:rgba(42,38,32,.09);color:var(--ink);fill:none;stroke:var(--ink);stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round;flex:none}',
            '#view-health #health2-panel .h2w-sub{font-family:' + MONO + ';font-size:8.5px;font-weight:500;letter-spacing:.08em;color:rgba(42,38,32,.7);text-align:right;white-space:nowrap;text-transform:uppercase}',
            '#view-health #health2-panel .h2w-bmi{display:inline-flex;align-items:center;gap:6px;min-width:0;padding:5px 10px 5px;border-radius:12px;border:1px solid rgba(42,38,32,.16);background:rgba(42,38,32,.06);white-space:nowrap}',
            '#view-health #health2-panel .h2w-bmi .k{font-family:' + MONO + ';font-size:8px;font-weight:500;letter-spacing:.12em;color:var(--h2-mute)}',
            '#view-health #health2-panel .h2w-bmi b{font-family:' + MONO + ';font-size:17px;font-weight:600;line-height:1;color:var(--h2-hi);letter-spacing:-.01em}',
            '#view-health #health2-panel .h2w-bmi .w{font-family:' + SANS + ';font-size:9.5px;color:var(--h2-mute);white-space:nowrap}',
            '#view-health #health2-panel .h2w-bmi.off b{font-size:15px;color:rgba(107,99,87,.7)}',
            '#view-health #health2-panel .h2w-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px 8px;margin-top:14px}',
            '#view-health #health2-panel .h2w-grid .h2-fld{margin-top:0;min-width:0}',
            '#view-health #health2-panel .h2w-grid .h2-input{min-height:42px;padding:9px 11px;font-size:13px}',
            '#view-health #health2-panel .h2w-wide{grid-column:1/-1;min-width:0}',
            '#view-health #health2-panel .h2w-sex{display:flex;align-items:center;flex-wrap:wrap;gap:6px;margin-top:12px}',
            '#view-health #health2-panel .h2w-sex .lbl{font-family:' + MONO + ';font-size:8.5px;letter-spacing:.1em;color:var(--h2-mute);margin-right:4px;text-transform:uppercase}',
            '#view-health #health2-panel .h2w-sex .h2-grp{min-height:30px;padding:5px 10px;font-size:8px;flex:0 1 auto}',
            '#view-health #health2-panel .h2w-save{display:flex;width:100%;flex:none;min-height:46px;margin-top:14px;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase}',

            /* --- «Данные»: динамика веса --- */
            '#view-health #health2-panel .h2w-stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:7px;margin-top:13px}',
            '#view-health #health2-panel .h2w-st{min-width:0;padding:9px 6px 8px 9px;border:1px solid rgba(44,40,34,.06);border-radius:12px;background:linear-gradient(180deg,rgba(28,26,22,.03),rgba(28,26,22,.008));border-left:1px solid rgba(44,40,34,.06)}',
            '#view-health #health2-panel .h2w-st:first-child{border-left:1px solid rgba(44,40,34,.06);padding-left:9px}',
            '#view-health #health2-panel .h2w-st .k{font-family:' + MONO + ';font-size:7.5px;font-weight:600;letter-spacing:.12em;color:var(--h2-mute);line-height:1.3}',
            '#view-health #health2-panel .h2w-st .v{font-family:' + MONO + ';font-size:15px;font-weight:600;line-height:1.2;letter-spacing:-.01em;color:var(--h2-hi);margin-top:6px;white-space:nowrap;overflow:hidden;text-overflow:clip}',
            '#view-health #health2-panel .h2w-st .v .u{font-family:' + MONO + ';font-size:8px;font-weight:400;color:var(--h2-mute);margin-left:3px}',
            '#view-health #health2-panel .h2w-st .s{font-size:8px;line-height:1.35;color:rgba(107,99,87,.8);margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '#view-health #health2-panel .h2w-chart{display:block;width:100%;height:auto;margin-top:14px;overflow:visible;border-radius:14px}',
            '#view-health #health2-panel .h2w-chart text{font-family:' + MONO + '}',
            '#view-health #health2-panel .h2w-chart .ax{fill:#6b6357;font-size:9px;font-family:' + MONO + '}',
            '#view-health #health2-panel .h2w-chart .gl{stroke:rgba(44,40,34,.07);stroke-width:1}',
            '#view-health #health2-panel .h2w-chart .goalline{stroke:rgba(42,38,32,.5);stroke-width:1;stroke-dasharray:3 3}',
            '#view-health #health2-panel .h2w-chart .goaltext{fill:var(--h2-amber);font-size:8.5px;letter-spacing:.04em;font-family:' + MONO + '}',
            '#view-health #health2-panel .h2w-chart .glow{fill:none;stroke:rgba(42,38,32,.18);stroke-width:6;stroke-linejoin:round;stroke-linecap:round}',
            '#view-health #health2-panel .h2w-chart .ln{fill:none;stroke:var(--ink);stroke-width:2.2;stroke-linejoin:round;stroke-linecap:round}',
            '#view-health #health2-panel .h2w-chart .pt{fill:#f1ebe0;stroke:var(--h2-amber);stroke-width:1.6}',
            '#view-health #health2-panel .h2w-chart .pt.last{fill:var(--ink);stroke:var(--ink);stroke-width:1.2;filter:drop-shadow(0 0 5px rgba(42,38,32,.55))}',
            '#view-health #health2-panel .h2w-chart .halo{fill:var(--ink);opacity:.13}',
            '#view-health #health2-panel .h2w-chart .one{fill:var(--ink);font-size:11px;font-family:' + MONO + '}',
            '#view-health #health2-panel .h2w-note{font-family:' + SANS + ';font-size:10.5px;line-height:1.55;color:var(--h2-mute);margin-top:10px;letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2w-rec{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:8px;margin-top:14px;padding-top:13px;border-top:1px solid rgba(44,40,34,.07)}',
            '#view-health #health2-panel .h2w-rec .h2-fld{margin-top:0;min-width:0}',
            '#view-health #health2-panel .h2w-rec .h2-input{min-height:42px;padding:9px 10px;font-size:12.5px}',
            '#view-health #health2-panel .h2w-add{display:flex;width:100%;flex:none;min-height:46px;margin-top:10px;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase}',
            '#view-health #health2-panel .h2w-list{margin-top:15px}',
            '#view-health #health2-panel .h2w-lcap{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-family:' + MONO + ';font-size:8px;font-weight:600;letter-spacing:.12em;text-transform:uppercase;color:rgba(42,38,32,.7);margin-bottom:4px}',
            '#view-health #health2-panel .h2w-lcap .c{color:var(--h2-mute);letter-spacing:.04em;font-weight:500}',
            '#view-health #health2-panel .h2w-lrow{display:flex;align-items:center;gap:8px;padding:9px 2px;border-bottom:1px solid rgba(44,40,34,.055);font-family:' + MONO + ';font-size:9.5px}',
            '#view-health #health2-panel .h2w-lrow:last-child{border-bottom:none;padding-bottom:0}',
            '#view-health #health2-panel .h2w-ld{color:#6b6357;flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.02em}',
            '#view-health #health2-panel .h2w-lv{color:var(--h2-hi);font-size:12px;font-weight:600;white-space:nowrap;letter-spacing:0}',
            '#view-health #health2-panel .h2w-lv .u{font-size:8px;font-weight:400;color:var(--h2-mute);margin-left:3px}',
            '#view-health #health2-panel .h2w-ldl{font-size:8.5px;color:var(--h2-mute);min-width:48px;text-align:right;white-space:nowrap}',
            '#view-health #health2-panel .h2w-del{width:26px;height:26px;flex:0 0 26px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid transparent;border-radius:8px;background:transparent;color:rgba(107,99,87,.6);font-family:' + SANS + ';font-size:14px;line-height:1;cursor:pointer;transition:border-color .16s,background .16s,color .16s}',
            '#view-health #health2-panel .h2w-del:hover{border-color:rgba(42,38,32,.4);background:rgba(42,38,32,.08);color:var(--ink)}',

            /* --- «Данные»: быстрые показатели (вода, шаги) --- */
            '#view-health #health2-panel .h2-quickcard{padding:17px 14px 14px}',
            '#view-health #health2-panel .h2-quick{gap:8px}',
            '#view-health #health2-panel .h2-qm{min-width:0;padding:12px 12px 11px;border:1px solid rgba(44,40,34,.07);border-radius:15px;border-left:1px solid rgba(44,40,34,.07);background:radial-gradient(120% 100% at 100% 0,rgba(42,38,32,.07),transparent 60%),linear-gradient(180deg,rgba(28,26,22,.028),rgba(28,26,22,.008));text-align:left;font-family:inherit;color:var(--h2-text)}',
            '#view-health #health2-panel .h2-qm:first-child{border-left:1px solid rgba(44,40,34,.07)}',
            '#view-health #health2-panel .h2-qm .k{display:flex;align-items:center;gap:7px;font-family:' + SANS + ';font-size:11px;font-weight:500;color:var(--h2-mute);letter-spacing:0;text-transform:none;line-height:1.2}',
            '#view-health #health2-panel .h2-qm .k svg{width:17px;height:17px;flex:0 0 auto;fill:none;stroke:var(--ink);stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round}',
            '#view-health #health2-panel .h2-qm .v{font-family:' + MONO + ';font-size:20px;font-weight:600;line-height:1.1;letter-spacing:-.01em;color:var(--h2-hi);margin-top:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '#view-health #health2-panel .h2-qm .v .u{font-family:' + MONO + ';font-size:9px;font-weight:400;color:var(--h2-mute);margin-left:3px}',
            '#view-health #health2-panel .h2-qm .s{font-family:' + MONO + ';font-size:8px;line-height:1.3;color:rgba(107,99,87,.7);margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            '#view-health #health2-panel .h2-qbar{height:4px;margin-top:10px;border-radius:999px;background:rgba(28,26,22,.07);overflow:hidden}',
            '#view-health #health2-panel .h2-qbar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#35332d,#dbd7dd);box-shadow:0 0 8px rgba(42,38,32,.35);transition:width .3s ease}',
            '#view-health #health2-panel .h2-qm-tap{cursor:pointer}',
            '#view-health #health2-panel .h2-qm-tap:hover .v{color:var(--ink)}',
            '#view-health #health2-panel .h2-qm-act{display:flex;gap:5px;margin-top:8px}',
            '#view-health #health2-panel .h2-qbtn{width:28px;height:26px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid rgba(44,40,34,.12);border-radius:8px;background:rgba(28,26,22,.03);color:var(--h2-hi);font-family:' + MONO + ';font-size:13px;line-height:1;cursor:pointer;transition:border-color .16s,background .16s,transform .1s}',
            '#view-health #health2-panel .h2-qbtn:hover{border-color:rgba(42,38,32,.45);background:rgba(42,38,32,.1)}',
            '#view-health #health2-panel .h2-qbtn[disabled]{opacity:.32}',
            '#view-health #health2-panel .h2-qbtn:active{transform:scale(.94)}',
            '#view-health #health2-panel .h2-qinp{width:100%;min-width:0;border:0;border-bottom:1px dashed rgba(42,38,32,.35);border-radius:0;background:transparent;color:var(--h2-hi);font-family:' + MONO + ';font-size:18px;font-weight:600;line-height:1.2;padding:0 0 2px;outline:none;appearance:textfield;-moz-appearance:textfield}',
            '#view-health #health2-panel .h2-qinp::-webkit-outer-spin-button,#view-health #health2-panel .h2-qinp::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}',
            '#view-health #health2-panel .h2-qinp:focus{border-color:var(--h2-amber)}',
            '#view-health #health2-panel .h2-qinp::placeholder{color:rgba(107,99,87,.45)}',

            /* --- «Данные»: строка дневника питания --- */
            '#view-health #health2-panel .h2-card.h2-dirow{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:60px;padding:13px 15px;border-radius:18px;cursor:pointer;text-align:left;font-family:inherit;color:var(--h2-text);background:radial-gradient(120% 120% at 100% 0,rgba(42,38,32,.07),transparent 60%),linear-gradient(180deg,#f1ebe0 0%,#f1ebe0 100%);transition:border-color .2s,transform .12s}',
            '#view-health #health2-panel .h2-card.h2-dirow:hover{border-color:rgba(42,38,32,.32)}',
            '#view-health #health2-panel .h2-card.h2-dirow:active{transform:scale(.99)}',
            '#view-health #health2-panel .h2-diary-main{display:flex;flex-direction:row;align-items:center;gap:11px;min-width:0}',
            '#view-health #health2-panel .h2-diary-main svg{width:19px;height:19px;padding:8px;box-sizing:content-box;border-radius:11px;border:1px solid rgba(42,38,32,.16);background:rgba(42,38,32,.09);fill:none;stroke:var(--ink);stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round;flex:none}',
            '#view-health #health2-panel .h2-diary-t{font-family:' + SANS + ';font-size:13px;font-weight:600;letter-spacing:.005em;color:var(--h2-text);line-height:1.3}',
            '#view-health #health2-panel .h2-diary-go{font-family:' + MONO + ';font-size:8px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;color:var(--h2-amber);white-space:nowrap;padding:5px 9px;border-radius:999px;border:1px solid rgba(42,38,32,.2);background:rgba(42,38,32,.06)}',

            /* --- «История»: строки осмотров и записей --- */
            '#view-health #health2-panel .h2-hist-groups{gap:6px;max-height:none;overflow:visible}',
            '#view-health #health2-panel .h2q-exam{border-top:1px solid rgba(44,40,34,.065);padding:0;margin-top:10px}',
            '#view-health #health2-panel .h2q-exam summary{display:grid;grid-template-columns:auto 1fr;gap:3px 10px;padding:10px 4px;border-radius:10px;cursor:pointer;list-style:none;outline:none;transition:background .18s}',
            '#view-health #health2-panel .h2q-exam summary:hover{background:rgba(42,38,32,.04)}',
            '#view-health #health2-panel .h2q-exam summary::-webkit-details-marker{display:none}',
            '#view-health #health2-panel .h2q-exam summary::marker{content:""}',
            '#view-health #health2-panel .h2q-exam-d{font-family:' + MONO + ';font-size:8.5px;letter-spacing:.03em;color:var(--h2-mute);white-space:nowrap;padding-top:1px}',
            '#view-health #health2-panel .h2q-exam-t{font-family:' + SANS + ';font-size:11.5px;font-weight:600;letter-spacing:.02em;color:var(--h2-hi);line-height:1.4}',
            '#view-health #health2-panel .h2q-exam-r{grid-column:1/-1;font-family:' + SANS + ';font-size:11px;line-height:1.5;color:var(--h2-mute);letter-spacing:0}',
            '#view-health #health2-panel .h2q-exam[open] summary{margin-bottom:4px}',
            '#view-health #health2-panel .h2q-exam[open] .h2q-exam-t{color:var(--ink)}',
            '#view-health #health2-panel .h2q-exam-body{padding:2px 0 8px 12px;border-left:1px solid rgba(42,38,32,.22);margin-top:4px;animation:h2Rise .3s cubic-bezier(.22,.61,.36,1) both}',
            '#view-health #health2-panel .h2q-exam-syms{font-family:' + SANS + ';font-size:11.5px;line-height:1.55;color:var(--ink);margin-top:3px}',
            '#view-health #health2-panel .h2q-exam-trend{font-family:' + MONO + ';font-size:9px;line-height:1.5;color:var(--h2-mute);margin-top:6px}',
            '#view-health #health2-panel .h2q-exam-trend b{font-weight:600;color:var(--h2-hi)}',
            '#view-health #health2-panel .h2q-ans{display:flex;flex-direction:column;gap:2px;margin-top:7px;padding:6px 10px;border-radius:10px;background:rgba(28,26,22,.018)}',
            '#view-health #health2-panel .h2q-ans span{font-family:' + MONO + ';font-size:8px;line-height:1.45;color:var(--h2-mute);letter-spacing:.02em}',
            '#view-health #health2-panel .h2q-ans b{font-family:' + SANS + ';font-size:11px;font-weight:500;line-height:1.45;color:#2c2822}',
            '#view-health #health2-panel .h2-entry{position:relative;margin-top:10px;padding:12px 12px 12px;border-radius:15px;border:1px solid rgba(44,40,34,.07);background:linear-gradient(160deg,rgba(28,26,22,.03),rgba(28,26,22,.008));transition:border-color .18s,background .18s}',
            '#view-health #health2-panel .h2-entry:hover{border-color:rgba(42,38,32,.2)}',
            '#view-health #health2-panel .h2-entry-top{display:flex;justify-content:space-between;align-items:center;gap:8px;padding-right:30px;font-family:' + MONO + ';font-size:9px;letter-spacing:.04em;color:var(--h2-mute)}',
            '#view-health #health2-panel .h2-entry-date{color:#464036}',
            '#view-health #health2-panel .h2-entry-temp{color:var(--h2-amber);padding:2px 8px;border-radius:999px;background:rgba(42,38,32,.08);border:1px solid rgba(42,38,32,.16);font-size:8px;white-space:nowrap;letter-spacing:.03em}',
            '#view-health #health2-panel .h2-entry-items{gap:6px;margin-top:9px}',
            '#view-health #health2-panel .h2-entry .h2-tag{display:inline-flex;align-items:center;gap:4px;padding:4px 9px;border-radius:999px;border:1px solid rgba(44,40,34,.1);background:rgba(28,26,22,.028);color:#464036;font-family:' + SANS + ';font-size:10.5px;line-height:1.3;letter-spacing:0}',
            '#view-health #health2-panel .h2-entry .h2-tag.danger{border-color:rgba(42,38,32,.5);background:rgba(42,38,32,.08);color:var(--ink)}',
            '#view-health #health2-panel .h2-entry .h2-tag .h2-bars{margin-left:2px;margin-right:0}',
            '#view-health #health2-panel .h2-memo{margin-top:9px;padding:8px 10px;border-left:2px solid rgba(42,38,32,.35);border-radius:0 10px 10px 0;background:rgba(28,26,22,.018);font-family:' + SANS + ';font-size:11.5px;line-height:1.55;color:#6b6357;white-space:pre-wrap;word-break:break-word}',
            '#view-health #health2-panel .h2-del{position:absolute;top:8px;right:8px;width:26px;height:26px;padding:0;display:inline-flex;align-items:center;justify-content:center;border:1px solid transparent;border-radius:9px;background:transparent;color:rgba(107,99,87,.55);font-family:' + SANS + ';font-size:11px;line-height:1;cursor:pointer;transition:border-color .16s,background .16s,color .16s}',
            '#view-health #health2-panel .h2-del:hover{border-color:rgba(42,38,32,.4);background:rgba(42,38,32,.08);color:var(--ink)}'
        );
        css.push(
            /* --- «Состояние»: старт разбора --- */
            '#view-health #health2-panel .h2q-pane{animation:h2Rise .5s cubic-bezier(.22,.61,.36,1) both;scroll-margin-top:96px}',
            '#view-health #health2-panel .h2q-top{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px}',
            '#view-health #health2-panel .h2q-topic{display:inline-flex;align-items:center;gap:7px;font-family:' + MONO + ';font-size:9px;font-weight:600;letter-spacing:.14em;color:var(--h2-amber);text-transform:uppercase;line-height:1.4}',
            '#view-health #health2-panel .h2q-topic::before{content:"";width:5px;height:5px;flex:none;border-radius:50%;background:var(--h2-amber);box-shadow:0 0 8px rgba(42,38,32,.8)}',
            '#view-health #health2-panel .h2q-step{font-family:' + MONO + ';font-size:8.5px;font-weight:500;letter-spacing:.04em;color:var(--h2-mute);white-space:nowrap}',
            '#view-health #health2-panel .h2q-ask{font-family:' + SANS + ';font-size:23px;font-weight:700;line-height:1.16;letter-spacing:-.015em;color:var(--h2-bright);margin-top:12px}',
            '#view-health #health2-panel .h2q-hint{font-family:' + SANS + ';font-size:11.5px;line-height:1.62;color:var(--h2-mute);margin-top:8px;letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2q-sub{display:flex;align-items:center;gap:8px;font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.13em;color:rgba(42,38,32,.72);text-transform:uppercase;margin-top:16px;line-height:1.4}',
            '#view-health #health2-panel .h2q-sub::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,rgba(44,40,34,.09),transparent)}',
            '#view-health #health2-panel .h2q-lbl{display:block;font-family:' + MONO + ';font-size:8px;font-weight:600;letter-spacing:.12em;color:rgba(42,38,32,.7);text-transform:uppercase;margin-top:12px;line-height:1.45}',
            '#view-health #health2-panel .h2q-txt{font-family:' + SANS + ';font-size:11.5px;line-height:1.58;color:#464036;margin-top:4px;letter-spacing:0}',
            '#view-health #health2-panel .h2q-txt.dim{color:var(--h2-mute);font-size:11px}',
            '#view-health #health2-panel .h2q-link{display:inline-flex;align-items:center;gap:5px;margin-top:12px;padding:7px 0;border:none;background:transparent;color:var(--h2-amber);font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;line-height:1.4;cursor:pointer;text-align:left;transition:color .18s}',
            '#view-health #health2-panel .h2q-link:hover{color:var(--h2-hi)}',
            '#view-health #health2-panel .h2q-searchrow{margin-top:14px}',
            '#view-health #health2-panel .h2q-search{width:100%;min-height:46px;padding:11px 14px;border-radius:13px;border:1px solid rgba(44,40,34,.1);background:rgba(248,244,235,.55);color:var(--h2-text);font-family:' + SANS + ';font-size:13.5px;line-height:1.4;outline:none;transition:border-color .18s,box-shadow .18s,background .18s}',
            '#view-health #health2-panel .h2q-search:focus{border-color:rgba(42,38,32,.65);background:rgba(248,244,235,.75);box-shadow:0 0 0 3px rgba(42,38,32,.12)}',
            '#view-health #health2-panel .h2q-search::placeholder{color:rgba(107,99,87,.55);opacity:1}',
            '#view-health #health2-panel .h2q-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:10px}',
            '#view-health #health2-panel .h2q-tile{position:relative;display:flex;flex-direction:column;align-items:flex-start;gap:2px;padding:11px 11px 10px;border:1px solid rgba(44,40,34,.07);border-radius:15px;background:linear-gradient(160deg,rgba(28,26,22,.035),rgba(28,26,22,.008));color:var(--h2-text);font-family:inherit;text-align:left;cursor:pointer;overflow:hidden;transition:border-color .18s,transform .18s,background .18s,box-shadow .18s;-webkit-tap-highlight-color:transparent}',
            '#view-health #health2-panel .h2q-tile:hover{border-color:rgba(42,38,32,.35);background:linear-gradient(160deg,rgba(42,38,32,.08),rgba(28,26,22,.012));transform:translateY(-1px);box-shadow:0 8px 20px rgba(248,244,235,.24)}',
            '#view-health #health2-panel .h2q-tile:active{transform:scale(.98)}',
            '#view-health #health2-panel .h2q-tile:focus-visible{outline:2px solid rgba(42,38,32,.7);outline-offset:2px}',
            '#view-health #health2-panel .h2q-ico{display:inline-flex;align-items:center;justify-content:center;width:34px;height:34px;border-radius:11px;border:1px solid rgba(42,38,32,.16);background:rgba(42,38,32,.09);color:var(--ink);line-height:0;opacity:1;margin-bottom:5px;transition:background .18s,border-color .18s,box-shadow .18s}',
            '#view-health #health2-panel .h2q-tile:hover .h2q-ico{background:rgba(42,38,32,.15);border-color:rgba(42,38,32,.3);box-shadow:0 0 14px rgba(42,38,32,.14)}',
            '#view-health #health2-panel .h2q-ico svg{width:20px;height:20px;display:block}',
            '#view-health #health2-panel .h2q-tl{font-family:' + MONO + ';font-size:10px;font-weight:600;letter-spacing:.08em;color:#2c2822;margin-top:4px;line-height:1.3;text-transform:uppercase}',
            '#view-health #health2-panel .h2q-th{font-family:' + SANS + ';font-size:9.5px;line-height:1.4;color:var(--h2-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;letter-spacing:0}',
            '#view-health #health2-panel .h2q-cats{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '#view-health #health2-panel .h2q-cat{display:inline-flex;align-items:center;min-height:30px;padding:6px 11px;border:1px solid rgba(44,40,34,.09);border-radius:999px;background:rgba(28,26,22,.02);color:var(--h2-mute);font-family:' + MONO + ';font-size:8px;font-weight:600;letter-spacing:.07em;line-height:1.3;text-transform:uppercase;cursor:pointer;transition:border-color .16s,background .16s,color .16s}',
            '#view-health #health2-panel .h2q-cat:hover{border-color:rgba(42,38,32,.3);color:var(--h2-text)}',
            '#view-health #health2-panel .h2q-cat.on{border-color:rgba(42,38,32,.45);background:rgba(42,38,32,.12);color:var(--h2-hi);box-shadow:0 0 14px rgba(42,38,32,.08)}',
            '#view-health #health2-panel .h2q-chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '#view-health #health2-panel .h2q-chip{padding:6px 10px;border:1px solid rgba(44,40,34,.1);border-radius:999px;background:rgba(28,26,22,.025);color:var(--h2-text);font-family:' + SANS + ';font-size:11px;line-height:1.3;cursor:pointer;transition:border-color .16s,background .16s,color .16s}',
            '#view-health #health2-panel .h2q-chip:hover{border-color:rgba(42,38,32,.35)}',
            '#view-health #health2-panel .h2q-chip.on{border-color:rgba(42,38,32,.5);background:rgba(42,38,32,.12);color:var(--h2-hi)}',
            '#view-health #health2-panel .h2q-chip.on.dng{border-color:rgba(42,38,32,.6);background:rgba(42,38,32,.14);color:var(--ink)}',
            '#view-health #health2-panel .h2q-syms{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
            '#view-health #health2-panel .h2q-sym{min-height:34px;padding:7px 11px;border:1px solid rgba(44,40,34,.085);border-radius:10px;background:linear-gradient(180deg,rgba(28,26,22,.04),rgba(28,26,22,.015));color:#464036;font-family:' + SANS + ';font-size:11.5px;line-height:1.3;text-align:left;cursor:pointer;transition:border-color .16s,background .16s,transform .16s,color .16s,box-shadow .16s}',
            '#view-health #health2-panel .h2q-sym:hover{border-color:rgba(42,38,32,.38);color:var(--ink);transform:translateY(-1px)}',
            '#view-health #health2-panel .h2q-sym.on{border-color:rgba(42,38,32,.55);background:rgba(42,38,32,.13);color:var(--ink);box-shadow:0 0 14px rgba(42,38,32,.1)}',
            '#view-health #health2-panel .h2q-sym.dng{border-color:rgba(42,38,32,.45)}',
            '#view-health #health2-panel .h2q-sym.on.dng{border-color:rgba(42,38,32,.8);background:rgba(42,38,32,.15);color:var(--ink)}',
            '#view-health #health2-panel .h2q-more{display:flex;align-items:center;justify-content:center;width:100%;min-height:40px;margin-top:8px;padding:8px 10px;border:1px dashed rgba(42,38,32,.25);border-radius:12px;background:rgba(42,38,32,.03);color:var(--h2-amber);font-family:' + MONO + ';font-size:8px;font-weight:600;letter-spacing:.07em;text-transform:uppercase;cursor:pointer;transition:border-color .16s,background .16s}',
            '#view-health #health2-panel .h2q-more:hover{border-color:rgba(42,38,32,.45);background:rgba(42,38,32,.07)}',
            '#view-health #health2-panel .h2q-empty{padding:16px 14px;border:1px dashed rgba(44,40,34,.13);border-radius:13px;background:rgba(28,26,22,.015);font-family:' + SANS + ';font-size:11.5px;line-height:1.55;color:var(--h2-mute);margin-top:8px;text-align:center;letter-spacing:0;text-transform:none}',
            '#view-health #health2-panel .h2q-beginrow{margin-top:14px}',
            '#view-health #health2-panel .h2q-begin{display:flex;width:100%;min-height:48px;font-size:11px;letter-spacing:.14em;text-transform:uppercase}',
            '#view-health #health2-panel .h2q-begin[disabled]{opacity:.4}',
            '#view-health #health2-panel .h2q-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:16px}',
            '#view-health #health2-panel .h2q-stat{min-width:0;padding:9px 10px;border:1px solid rgba(44,40,34,.06);border-radius:12px;border-top:1px solid rgba(44,40,34,.06);background:rgba(28,26,22,.02)}',
            '#view-health #health2-panel .h2q-stat b{display:block;font-family:' + MONO + ';font-size:11px;font-weight:600;line-height:1.3;color:var(--h2-hi);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:0}',
            '#view-health #health2-panel .h2q-stat span{display:block;font-family:' + MONO + ';font-size:7.5px;font-weight:500;color:var(--h2-mute);margin-top:4px;letter-spacing:.08em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',

            /* --- «Состояние»: вопросы --- */
            '#view-health #health2-panel .h2q-prog{height:4px;border-radius:999px;background:rgba(28,26,22,.065);margin-top:12px;overflow:hidden}',
            '#view-health #health2-panel .h2q-prog i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#dbd7dd,#dbd7dd);box-shadow:0 0 10px rgba(42,38,32,.5);transition:width .35s cubic-bezier(.22,.61,.36,1)}',
            '#view-health #health2-panel .h2q-pickline{font-family:' + MONO + ';font-size:8.5px;line-height:1.4;color:var(--h2-mute);margin-top:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;letter-spacing:.02em}',
            '#view-health #health2-panel .h2q-q{font-family:' + SANS + ';font-size:19px;font-weight:600;line-height:1.3;letter-spacing:-.005em;color:var(--h2-bright);margin-top:14px}',
            '#view-health #health2-panel .h2q-opts{display:flex;flex-direction:column;gap:7px;margin-top:14px}',
            '#view-health #health2-panel .h2q-opt{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;min-height:48px;padding:11px 14px;border:1px solid rgba(44,40,34,.085);border-radius:14px;background:linear-gradient(180deg,rgba(28,26,22,.04),rgba(28,26,22,.012));color:#2c2822;font-family:' + SANS + ';font-size:13px;font-weight:500;line-height:1.35;letter-spacing:0;text-align:left;cursor:pointer;transition:border-color .18s,background .18s,box-shadow .18s,transform .12s;-webkit-tap-highlight-color:transparent}',
            '#view-health #health2-panel .h2q-opt:hover{border-color:rgba(42,38,32,.45);background:linear-gradient(180deg,rgba(42,38,32,.1),rgba(42,38,32,.03));box-shadow:0 6px 18px rgba(248,244,235,.25)}',
            '#view-health #health2-panel .h2q-opt:active{transform:scale(.995)}',
            '#view-health #health2-panel .h2q-opt:focus-visible{outline:2px solid rgba(42,38,32,.7);outline-offset:2px}',
            '#view-health #health2-panel .h2q-opt .a{color:var(--h2-amber);opacity:.75;font-size:12px;flex:none}',
            '#view-health #health2-panel .h2q-scale{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px}',
            '#view-health #health2-panel .h2q-opt.sc{justify-content:center;min-height:46px;padding:10px 4px;font-family:' + MONO + ';font-size:13px;font-weight:600;color:var(--h2-hi);text-align:center}',
            '#view-health #health2-panel .h2q-opt.sc:nth-child(n+8){border-color:rgba(42,38,32,.4);color:var(--ink)}',
            '#view-health #health2-panel .h2q-opt.sc:nth-child(n+8):hover{border-color:rgba(42,38,32,.75);background:rgba(42,38,32,.12)}',
            '#view-health #health2-panel .h2q-foot{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:14px;padding-top:4px;border-top:1px solid rgba(44,40,34,.06)}',
            '#view-health #health2-panel .h2q-foot .h2-micro{margin:0}',
            '#view-health #health2-panel .h2q-back{min-height:36px;border:none;background:transparent;color:var(--h2-mute);font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;padding:8px 0;transition:color .18s}',
            '#view-health #health2-panel .h2q-back:hover{color:var(--h2-amber)}',
            '#view-health #health2-panel .h2q-back[disabled]{opacity:.32}',

            /* --- «Состояние»: результат разбора --- */
            '#view-health #health2-panel .h2q-urgent{position:relative;overflow:hidden;border:1px solid rgba(42,38,32,.5);border-radius:20px;padding:16px 14px 14px;background:radial-gradient(120% 90% at 100% 0,rgba(42,38,32,.16),transparent 60%),linear-gradient(180deg,#f1ebe0,#f1ebe0);margin-bottom:12px;box-shadow:0 14px 32px rgba(248,244,235,.32),inset 0 1px 0 rgba(42,38,32,.08);animation:h2Rise .5s cubic-bezier(.22,.61,.36,1) both}',
            '#view-health #health2-panel .h2q-urgent-t{font-family:' + MONO + ';font-size:10px;font-weight:700;letter-spacing:.14em;color:var(--ink);text-transform:uppercase;line-height:1.4}',
            '#view-health #health2-panel .h2q-urgent .h2q-hint{color:var(--ink)}',
            '#view-health #health2-panel .h2q-flag{font-family:' + SANS + ';font-size:11.5px;line-height:1.55;color:#2c2822;margin-top:8px;padding-left:10px;border-left:2px solid rgba(42,38,32,.45);letter-spacing:0}',
            '#view-health #health2-panel .h2q-flag b{font-weight:600;color:var(--ink)}',
            '#view-health #health2-panel .h2q-flag.call{color:var(--ink);border-left-color:var(--ink)}',
            '#view-health #health2-panel .h2q-flag.soon{color:var(--ink);border-left-color:var(--h2-amber)}',
            '#view-health #health2-panel .h2q-flag.doctor{color:#464036;border-left-color:rgba(44,40,34,.2)}',
            '#view-health #health2-panel .h2q-urgent-row{display:flex;align-items:baseline;gap:10px;margin-top:12px;padding:9px 11px;border-radius:12px;border:1px solid rgba(42,38,32,.25);background:rgba(248,244,235,.35);font-family:' + SANS + ';font-size:10.5px;line-height:1.45;color:var(--ink)}',
            '#view-health #health2-panel .h2q-urgent-row b{font-family:' + MONO + ';font-size:24px;font-weight:700;line-height:1;color:var(--ink);letter-spacing:.02em}',
            '#view-health #health2-panel .h2q-urgent .h2-btn{display:flex;width:100%;margin-top:12px;min-height:46px}',
            '#view-health #health2-panel .h2q-card-warn{border:1px solid rgba(42,38,32,.28);border-radius:16px;padding:13px 14px 12px;background:linear-gradient(160deg,rgba(42,38,32,.08),rgba(28,26,22,.012));margin-bottom:12px}',
            '#view-health #health2-panel .h2q-card-warn .h2q-lbl{margin-top:0}',
            '#view-health #health2-panel .h2q-result>.h2-card{margin-top:0;padding:18px 16px 16px}',
            '#view-health #health2-panel .h2q-reshead{font-family:' + SANS + ';font-size:21px;font-weight:700;line-height:1.2;letter-spacing:-.015em;color:var(--h2-bright);margin-top:2px}',
            '#view-health #health2-panel .h2q-ressub{font-family:' + MONO + ';font-size:8.5px;font-weight:500;line-height:1.5;color:rgba(42,38,32,.75);letter-spacing:.06em;margin-top:5px;text-transform:uppercase}',
            '#view-health #health2-panel .h2q-dir{position:relative;overflow:hidden;border:1px solid rgba(44,40,34,.075);border-radius:16px;padding:12px 12px 13px;margin-top:10px;background:radial-gradient(110% 90% at 100% 0,rgba(42,38,32,.06),transparent 58%),linear-gradient(180deg,rgba(28,26,22,.028),rgba(28,26,22,.008));animation:h2Rise .45s cubic-bezier(.22,.61,.36,1) both}',
            '#view-health #health2-panel .h2q-dir-h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}',
            '#view-health #health2-panel .h2q-dir-t{font-family:' + SANS + ';font-size:14px;font-weight:600;line-height:1.35;color:var(--h2-hi);letter-spacing:-.005em}',
            '#view-health #health2-panel .h2q-dir-spec{font-family:' + MONO + ';font-size:8px;line-height:1.4;color:var(--h2-mute);text-align:right;letter-spacing:.02em;max-width:45%}',
            '#view-health #health2-panel .h2q-conf{height:5px;border-radius:999px;background:rgba(28,26,22,.07);margin-top:12px;overflow:hidden}',
            '#view-health #health2-panel .h2q-conf i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#35332d,#dbd7dd);box-shadow:0 0 8px rgba(42,38,32,.4);transition:width .45s ease}',
            '#view-health #health2-panel .h2q-confrow{display:flex;justify-content:space-between;align-items:baseline;gap:8px;font-family:' + MONO + ';font-size:8px;letter-spacing:.09em;color:var(--h2-mute);margin-top:5px;text-transform:uppercase}',
            '#view-health #health2-panel .h2q-confrow b{font-size:11px;font-weight:700;color:var(--h2-hi)}',
            '#view-health #health2-panel .h2q-dir .h2q-lbl{margin-top:11px}',
            '#view-health #health2-panel .h2q-dir-flat{border:none;border-top:1px dashed rgba(44,40,34,.085);border-radius:0;background:transparent;padding:9px 0 0;margin-top:10px;animation:none;overflow:visible}',
            '#view-health #health2-panel .h2q-dir-flat .h2q-dir-t{font-size:12.5px;color:#464036}',
            '#view-health #health2-panel .h2q-dir-flat .h2q-txt.dim{font-size:11px;line-height:1.55}',
            '#view-health #health2-panel .h2q-dyn{border-top:1px dashed rgba(44,40,34,.085);margin-top:14px;padding-top:4px}',
            '#view-health #health2-panel .h2q-dyn-now{font-family:' + SANS + ';font-size:11.5px;line-height:1.5;color:#464036;margin-top:5px}',
            '#view-health #health2-panel .h2q-dyn-now b{font-weight:600;color:var(--h2-hi)}',
            '#view-health #health2-panel .h2q-dyn-list{margin-top:6px}',
            '#view-health #health2-panel .h2q-dyn-row{display:flex;align-items:baseline;gap:8px;padding:6px 0;border-bottom:1px solid rgba(44,40,34,.05);font-family:' + MONO + ';font-size:9px;color:var(--h2-mute)}',
            '#view-health #health2-panel .h2q-dyn-row:last-child{border-bottom:none}',
            '#view-health #health2-panel .h2q-dyn-row span{min-width:72px;color:#6b6357}',
            '#view-health #health2-panel .h2q-dyn-row b{font-weight:600;color:var(--h2-hi);flex:1}',
            '#view-health #health2-panel .h2q-dyn-row i{font-style:normal;color:var(--h2-mute);font-size:8.5px}',

            /* --- переключатель «Показать / Скрыть диагнозы» --- */
            '#view-health #health2-panel .h2q-diag-toggle{display:flex;align-items:center;gap:11px;width:100%;min-height:56px;margin-top:14px;padding:10px 12px;border:1px solid rgba(44,40,34,.08);border-radius:14px;background:linear-gradient(180deg,rgba(28,26,22,.032),rgba(28,26,22,.012));color:var(--h2-text);font-family:' + SANS + ';text-align:left;cursor:pointer;transition:border-color .18s,background .18s,box-shadow .18s;-webkit-tap-highlight-color:transparent}',
            '#view-health #health2-panel .h2q-diag-toggle:hover{border-color:rgba(42,38,32,.32);background:linear-gradient(180deg,rgba(42,38,32,.065),rgba(42,38,32,.02))}',
            '#view-health #health2-panel .h2q-diag-toggle:focus-visible{outline:2px solid rgba(42,38,32,.7);outline-offset:2px}',
            '#view-health #health2-panel .h2q-diag-toggle.is-open{border-color:rgba(42,38,32,.24);background:linear-gradient(180deg,rgba(42,38,32,.06),rgba(28,26,22,.012))}',
            '#view-health #health2-panel .h2q-diag-ico{display:inline-flex;align-items:center;justify-content:center;flex:none;width:34px;height:34px;border-radius:11px;border:1px solid rgba(42,38,32,.16);background:rgba(42,38,32,.08);color:var(--ink)}',
            '#view-health #health2-panel .h2q-diag-ico svg{width:18px;height:18px;display:block}',
            '#view-health #health2-panel .h2q-diag-txt{display:flex;flex-direction:column;gap:3px;flex:1;min-width:0}',
            '#view-health #health2-panel .h2q-diag-txt b{font-family:' + SANS + ';font-size:12px;font-weight:600;color:var(--h2-text);letter-spacing:.01em;line-height:1.3}',
            '#view-health #health2-panel .h2q-diag-toggle.is-open .h2q-diag-txt b{color:var(--h2-hi)}',
            '#view-health #health2-panel .h2q-diag-txt i{font-family:' + MONO + ';font-size:8px;font-style:normal;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:var(--h2-mute);line-height:1.3}',
            '#view-health #health2-panel .h2q-diag-arr{flex:none;display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:8px;border:1px solid rgba(44,40,34,.08);color:var(--h2-mute);font-family:' + MONO + ';font-size:11px;line-height:1;transition:color .2s,border-color .2s}',
            '#view-health #health2-panel .h2q-diag-toggle:hover .h2q-diag-arr{color:var(--h2-amber);border-color:rgba(42,38,32,.25)}',

            /* --- «Состояние»: живая панель настроения (mood.js) --- */
            '#view-health #mood-panel .mood-head{display:flex!important;align-items:center;justify-content:space-between;gap:10px;flex-wrap:nowrap;margin:0 0 12px;font-family:' + MONO + ';font-size:9.5px;font-weight:600;letter-spacing:.12em;line-height:1.4;text-transform:uppercase;color:var(--h2-amber)}',
            '#view-health #mood-panel .mood-head>span:first-child{display:inline-flex;align-items:center;gap:7px;letter-spacing:.12em;color:var(--h2-amber);font-size:inherit}',
            '#view-health #mood-panel .mood-head>span:first-child::before{content:"";width:5px;height:5px;flex:none;border-radius:50%;background:var(--h2-amber);box-shadow:0 0 8px rgba(42,38,32,.8)}',
            '#view-health #mood-panel .mood-head>span:last-child{font-family:' + MONO + ';font-size:8px;font-weight:500;letter-spacing:.05em;color:var(--h2-mute);text-transform:none;white-space:nowrap}',
            '#view-health #mood-panel .mood-big{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:100%;margin:0;padding:16px 14px 15px;border-radius:18px;border:1px solid rgba(42,38,32,.26);background:radial-gradient(110% 120% at 50% 0,rgba(42,38,32,.16),transparent 65%),linear-gradient(180deg,#e9e2d5 0%,#f1ebe0 100%);color:var(--h2-hi);font-family:' + SANS + ';cursor:pointer;text-align:center;text-transform:none;letter-spacing:0;line-height:1.3;box-shadow:0 10px 26px rgba(248,244,235,.34),inset 0 1px 0 rgba(28,26,22,.05);transition:border-color .2s,box-shadow .2s,transform .12s;-webkit-tap-highlight-color:transparent}',
            '#view-health #mood-panel .mood-big:hover{border-color:rgba(42,38,32,.5);box-shadow:0 12px 30px rgba(248,244,235,.4),0 0 24px rgba(42,38,32,.12),inset 0 1px 0 rgba(28,26,22,.06)}',
            '#view-health #mood-panel .mood-big:active{transform:scale(.985)}',
            '#view-health #mood-panel .mood-big:focus-visible{outline:2px solid rgba(42,38,32,.7);outline-offset:2px}',
            '#view-health #mood-panel #mood-big-text{display:inline-flex;align-items:center;justify-content:center;gap:12px;font-family:' + MONO + ';font-size:19px;font-weight:600;letter-spacing:.06em;line-height:1.25;color:var(--h2-bright);text-shadow:0 0 18px rgba(42,38,32,.25)}',
            '#view-health #mood-panel .mood-big-sub{display:block;font-family:' + SANS + ';font-size:10.5px;line-height:1.5;color:var(--h2-mute);margin:6px 0 0;letter-spacing:0;text-transform:none;text-align:center}',
            '#view-health #mood-panel #mood-experience{margin-top:14px!important}',
            '#view-health #mood-panel .mood-scale{display:grid;grid-template-columns:repeat(10,minmax(0,1fr));gap:4px;margin-top:2px}',
            '#view-health #mood-panel .mood-scale-btn{position:relative;min-height:44px;padding:10px 0;border-radius:10px;border:1px solid rgba(44,40,34,.075);background:linear-gradient(180deg,rgba(28,26,22,.04),rgba(28,26,22,.014));color:var(--h2-mute);font-family:' + MONO + ';font-size:12px;font-weight:600;line-height:1.2;text-align:center;cursor:pointer;transition:border-color .15s,background .15s,color .15s,transform .12s,box-shadow .15s;-webkit-tap-highlight-color:transparent}',
            '#view-health #mood-panel .mood-scale-btn:hover{border-color:rgba(42,38,32,.3);color:var(--h2-text);background:rgba(42,38,32,.06)}',
            '#view-health #mood-panel .mood-scale-btn:active{transform:scale(.95)}',
            '#view-health #mood-panel .mood-scale-btn.sel{border-color:rgba(42,38,32,.55);background:radial-gradient(100% 100% at 50% 0,rgba(42,38,32,.24),rgba(42,38,32,.06));color:var(--ink);box-shadow:0 0 0 1px rgba(42,38,32,.14),0 0 18px rgba(42,38,32,.18)}',
            '#view-health #mood-panel .mood-scale-btn.sel[data-band="low"]{border-color:rgba(42,38,32,.55);background:rgba(42,38,32,.16);color:#35332d;box-shadow:0 0 16px rgba(42,38,32,.16)}',
            '#view-health #mood-panel .mood-scale-btn.sel[data-band="high"]{border-color:rgba(72,106,83,.55);background:rgba(72,106,83,.15);color:#3e5e4a;box-shadow:0 0 16px rgba(72,106,83,.16)}',
            '#view-health #mood-panel .mood-scale-legend{display:flex;justify-content:space-between;gap:8px;margin-top:7px;font-family:' + MONO + ';font-size:8px;letter-spacing:.02em;color:rgba(107,99,87,.75);line-height:1.4}',
            '#view-health #mood-panel .mood-note{font-family:' + SANS + ';font-size:11px;line-height:1.55;color:var(--h2-mute);margin-top:8px}',
            '#view-health #mood-panel .mood-field{display:flex;flex-direction:column;gap:6px;margin-top:12px;min-width:0;font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.1em;text-transform:uppercase;color:var(--h2-mute)}',
            '#view-health #mood-panel .mood-field>span{display:block;margin:0;font-family:inherit;font-size:8.5px;letter-spacing:.1em;color:var(--h2-mute)}',
            '#view-health #mood-panel .mood-input,#view-health #mood-panel .mood-select{width:100%;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid rgba(44,40,34,.11);background-color:rgba(248,244,235,.55);color:var(--h2-text);font-family:' + SANS + ';font-size:13px;font-weight:500;line-height:1.4;letter-spacing:0;text-transform:none;outline:none;color-scheme:dark;transition:border-color .18s,box-shadow .18s,background-color .18s}',
            '#view-health #mood-panel textarea.mood-input{min-height:64px;resize:vertical;display:block}',
            '#view-health #mood-panel .mood-input:focus,#view-health #mood-panel .mood-select:focus{border-color:rgba(42,38,32,.65);background-color:rgba(248,244,235,.75);box-shadow:0 0 0 3px rgba(42,38,32,.12)}',
            '#view-health #mood-panel .mood-input::placeholder{color:rgba(107,99,87,.55);opacity:1}',
            '#view-health #mood-panel .mood-grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}',
            '#view-health #mood-panel .mood-grid2 .mood-field{margin-top:0}',
            '#view-health #mood-panel .mood-counter{font-family:' + MONO + ';font-size:8px;letter-spacing:.04em;color:rgba(107,99,87,.65);text-align:right;margin-top:4px;min-height:12px}',
            '#view-health #mood-panel .mood-counter.warn{color:var(--ink)}',
            '#view-health #mood-panel .mood-save{display:flex;align-items:center;justify-content:center;width:100%;min-height:46px;margin-top:14px;padding:11px 14px;border-radius:13px;border:1px solid rgba(42,38,32,.5);background:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 100%);color:#f1ebe0;font-family:' + SANS + ';font-size:12px;font-weight:700;letter-spacing:.05em;line-height:1.3;text-transform:uppercase;cursor:pointer;box-shadow:0 8px 22px rgba(42,38,32,.2),inset 0 1px 0 rgba(28,26,22,.45);transition:background .18s,transform .12s,box-shadow .18s}',
            '#view-health #mood-panel .mood-save:hover{background:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 100%)}',
            '#view-health #mood-panel .mood-save:active{transform:scale(.985)}',
            '#view-health #mood-panel .mood-save:focus-visible{outline:2px solid rgba(42,38,32,.8);outline-offset:2px}',
            '#view-health #mood-panel .mood-save-inline{display:block;width:100%;min-height:40px;margin-top:8px;padding:9px 12px;border-radius:12px;border:1px solid rgba(42,38,32,.4);background:rgba(42,38,32,.06);color:var(--ink);font-family:' + SANS + ';font-size:11px;font-weight:600;letter-spacing:.02em;line-height:1.4;text-transform:none;cursor:pointer;transition:border-color .18s,background .18s}',
            '#view-health #mood-panel .mood-save-inline:hover{border-color:rgba(42,38,32,.65);background:rgba(42,38,32,.12)}',
            '#view-health #mood-panel .mood-save-inline.mood-hidden{display:none!important}',
            '#view-health #mood-panel .mood-analytics{display:flex;align-items:center;gap:13px;margin:0;padding:12px;border-radius:15px;border:1px solid rgba(44,40,34,.065);background:linear-gradient(160deg,rgba(42,38,32,.055),rgba(28,26,22,.012))}',
            '#view-health #mood-panel .ma-ico{display:inline-flex;align-items:center;justify-content:center;flex:none;width:44px;height:44px;border-radius:14px;border:1px solid rgba(42,38,32,.18);background:rgba(42,38,32,.09);color:var(--ink);line-height:0}',
            '#view-health #mood-panel .ma-ico svg{width:22px;height:22px;display:block;stroke:currentColor;fill:none}',
            '#view-health #mood-panel .ma-body{min-width:0;flex:1;display:block}',
            '#view-health #mood-panel .ma-title{font-family:' + SANS + ';font-size:12.5px;font-weight:500;line-height:1.45;color:var(--h2-mute);letter-spacing:0;text-transform:none}',
            '#view-health #mood-panel .ma-title b{font-family:' + MONO + ';font-size:14px;font-weight:600;color:var(--h2-hi);letter-spacing:.01em;white-space:nowrap}',
            '#view-health #mood-panel .ma-sub{font-family:' + SANS + ';font-size:10.5px;line-height:1.5;color:rgba(107,99,87,.8);margin-top:3px;letter-spacing:0;text-transform:none}',
            '#view-health #mood-panel .ma-sub b{font-family:' + MONO + ';font-weight:600;font-size:11px}',

            /* --- адаптив и снижение анимации --- */
            '@media (max-width:380px){#view-health #health2-panel .h2q-ask{font-size:20px}#view-health #health2-panel .h2-qm .v{font-size:17px}#view-health #health2-panel .h2-qbtn{width:25px}#view-health #health2-panel .h2-qm{padding:10px 9px 9px}#view-health #health2-panel .h2w-st .v{font-size:13px}#view-health #health2-panel .h2w-st{padding:8px 4px 7px 7px}#view-health #health2-panel .h2w-st:first-child{padding-left:7px}#view-health #health2-panel .h2-btn{padding:10px 10px;font-size:11px}#view-health #mood-panel .mood-scale{gap:3px}#view-health #mood-panel .mood-scale-btn{min-height:40px;font-size:11px}#view-health #mood-panel #mood-big-text{font-size:17px}}',
            '@media (max-width:340px){#view-health #health2-panel .h2-row{flex-wrap:wrap}#view-health #health2-panel .h2-row .h2-btn{flex:1 1 100%}#view-health #health2-panel .h2-qm .k{font-size:10.5px}#view-health #health2-panel .h2-qm .k svg{width:15px;height:15px}}',
            '@media (prefers-reduced-motion:reduce){#view-health #health2-panel *,#view-health #mood-panel *{animation:none!important;transition:none!important}}'
        );
        return css.join("\n");
    }

    /* =================================================================
       «Здоровье» 1.3.8: инфографический хаб с фигурой человека, восемь
       разделов, навигация-плитки 4×2, кольца воды/шагов, статистика.
       Все классы с префиксом h2n-, чтобы не пересекаться со старыми.
       ================================================================= */
    function h2InfoCss() {
        var MONO = 'var(--u2-mono,"JetBrains Mono",ui-monospace,Consolas,monospace)';
        var SANS = 'var(--u2-sans,"Segoe UI",system-ui,-apple-system,"Roboto",sans-serif)';
        var P = '#view-health #health2-panel ';
        var css = [
            /* ---- хаб: графит + золотое свечение ---- */
            P + '.h2-card.h2n-hub{padding:14px 12px 12px;background:radial-gradient(120% 120% at 0% 0%,rgba(42,38,32,.16),transparent 52%),radial-gradient(90% 80% at 100% 100%,rgba(42,38,32,.07),transparent 60%),linear-gradient(180deg,#f1ebe0 0%,#f1ebe0 100%);border-color:rgba(42,38,32,.14);overflow:hidden}',
            P + '.h2-card.h2n-hub::after{content:"";position:absolute;inset:0;background-image:radial-gradient(rgba(42,38,32,.16) .6px,transparent .9px);background-size:14px 14px;opacity:.3;pointer-events:none;-webkit-mask-image:linear-gradient(180deg,#f8f4eb 0%,transparent 72%);mask-image:linear-gradient(180deg,#f8f4eb 0%,transparent 72%)}',
            P + '.h2n-hero{position:relative;z-index:1;display:grid;grid-template-columns:clamp(118px,40%,156px) minmax(0,1fr);align-items:center;gap:4px 10px;margin:2px 2px 12px}',
            P + '.h2n-hero-art{min-width:0}',
            P + '.h2n-fig{display:block;width:100%;height:auto;overflow:visible}',
            P + '.h2n-hero-txt{min-width:0;padding:2px 0 2px 2px}',
            P + '.h2n-hero-k{display:flex;align-items:center;gap:6px;font-family:' + MONO + ';font-size:8.5px;font-weight:600;letter-spacing:.2em;color:var(--ink);text-transform:uppercase;line-height:1.4}',
            P + '.h2n-hero-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:var(--ink);box-shadow:0 0 8px rgba(42,38,32,.9);flex:none}',
            P + '.h2n-hero-title{margin:7px 0 0;font-family:' + SANS + ';font-size:clamp(19px,5.6vw,24px);font-weight:600;line-height:1.08;letter-spacing:-.015em;color:var(--ink)}',
            P + '.h2n-hero-title em{display:block;font-style:normal;background:linear-gradient(92deg,#dbd7dd 0%,#dbd7dd 45%,#dbd7dd 100%);-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent}',
            P + '.h2n-hero-sub{margin:8px 0 0;font-family:' + SANS + ';font-size:11px;line-height:1.5;color:#6b6357;max-width:30ch}',
            P + '.h2n-hero-priv{display:flex;align-items:flex-start;gap:5px;margin-top:9px;font-family:' + MONO + ';font-size:8px;line-height:1.5;letter-spacing:.035em;color:#6b6357}',
            P + '.h2n-hero-priv svg{width:10px;height:10px;flex:none;margin-top:1px;fill:none;stroke:var(--ink);stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}',
            /* ---- навигация: 8 плиток, 4×2, без горизонтального скролла ---- */
            P + '.h2n-nav{position:relative;z-index:1;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px}',
            P + '.h2n-nav-tile{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:5px;min-width:0;min-height:66px;padding:10px 3px 8px;border-radius:13px;border:1px solid rgba(44,40,34,.075);background:linear-gradient(165deg,rgba(28,26,22,.035),rgba(28,26,22,.008));color:var(--ink);font-family:' + SANS + ';cursor:pointer;-webkit-tap-highlight-color:transparent;transition:border-color .2s ease,background .2s ease,color .2s ease,transform .12s ease}',
            P + '.h2n-nav-tile:hover{border-color:rgba(42,38,32,.3);background:linear-gradient(165deg,rgba(42,38,32,.08),rgba(28,26,22,.012));color:#464036}',
            P + '.h2n-nav-tile:active{transform:scale(.97)}',
            P + '.h2n-nav-tile:focus-visible{outline:2px solid rgba(42,38,32,.8);outline-offset:2px}',
            P + '.h2n-nav-ic{display:flex;align-items:center;justify-content:center;width:27px;height:27px;border-radius:9px;border:1px solid rgba(42,38,32,.13);background:rgba(42,38,32,.055);color:var(--ink);flex:none;transition:inherit}',
            P + '.h2n-ni{display:block;width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.55;stroke-linecap:round;stroke-linejoin:round}',
            P + '.h2n-nav-n{display:block;font-family:' + SANS + ';font-size:10.5px;font-weight:500;line-height:1.18;letter-spacing:.005em;text-align:center;color:inherit}',
            P + '.h2n-nav-tile.on{border-color:rgba(42,38,32,.5);background:radial-gradient(120% 120% at 50% 0,rgba(42,38,32,.22),transparent 65%),linear-gradient(165deg,rgba(42,38,32,.11),rgba(28,26,22,.018));color:var(--ink);box-shadow:0 0 0 1px rgba(42,38,32,.08),0 8px 20px rgba(248,244,235,.3),0 0 18px rgba(42,38,32,.1);animation:h2nNavOn .32s ease}',
            P + '.h2n-nav-tile.on .h2n-nav-ic{border-color:rgba(42,38,32,.45);background:radial-gradient(circle at 50% 30%,rgba(42,38,32,.3),rgba(42,38,32,.08));color:var(--ink);box-shadow:0 0 14px rgba(42,38,32,.28)}',
            P + '.h2n-nav-tile.on::after{content:"";position:absolute;left:22%;right:22%;bottom:0;height:1.5px;border-radius:2px;background:linear-gradient(90deg,transparent,#dbd7dd,transparent);box-shadow:0 0 8px rgba(42,38,32,.6)}',
            '@keyframes h2nNavOn{from{opacity:.55;transform:translateY(2px)}to{opacity:1;transform:none}}',
            /* ---- заголовок текущего раздела ---- */
            P + '.h2n-sechead{display:flex;align-items:flex-start;gap:11px;margin:4px 2px 12px;padding:0 2px}',
            P + '.h2n-sechead-ic{display:flex;align-items:center;justify-content:center;width:38px;height:38px;flex:none;border-radius:12px;border:1px solid rgba(42,38,32,.26);background:radial-gradient(120% 120% at 20% 0,rgba(42,38,32,.2),rgba(42,38,32,.04) 70%),rgba(241,235,224,.6);color:var(--ink);box-shadow:inset 0 1px 0 rgba(28,26,22,.06),0 6px 18px rgba(248,244,235,.25)}',
            P + '.h2n-sechead-ic .h2n-ni{width:21px;height:21px}',
            P + '.h2n-sechead-tx{min-width:0;flex:1}',
            P + '.h2n-sechead-k{font-family:' + MONO + ';font-size:8.5px;font-weight:500;line-height:1.5;letter-spacing:.14em;color:var(--ink);text-transform:uppercase}',
            P + '.h2n-sechead-k i{font-style:normal;opacity:.5;padding:0 2px}',
            P + '.h2n-sechead-t{margin-top:1px;font-family:' + SANS + ';font-size:20px;font-weight:600;line-height:1.2;letter-spacing:-.01em;color:var(--ink);overflow-wrap:break-word}',
            P + '.h2n-sechead-d{margin-top:4px;font-family:' + SANS + ';font-size:11.5px;line-height:1.45;color:#6b6357;max-width:46ch}',
            /* ---- кольцо прогресса и жидкие карточки ---- */
            P + '.h2n-fluid{padding:17px 15px 15px}',
            P + '.h2n-fluid-main{display:flex;align-items:center;gap:14px;margin-top:2px}',
            P + '.h2n-ring{position:relative;flex:0 0 118px;width:118px;height:118px}',
            P + '.h2n-ring svg{display:block;width:100%;height:100%;overflow:visible}',
            P + '.h2n-ring-bg{fill:none;stroke:rgba(44,40,34,.075);stroke-width:8}',
            P + '.h2n-ring-fg{fill:none;stroke-width:8;stroke-linecap:round;filter:drop-shadow(0 0 5px rgba(42,38,32,.38));transition:stroke-dashoffset .4s ease}',
            P + '.h2n-ring-c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;line-height:1}',
            P + '.h2n-ring-c b{font-family:' + MONO + ';font-size:29px;font-weight:600;letter-spacing:-.03em;color:var(--ink);line-height:1}',
            P + '.h2n-ring-c i{font-family:' + MONO + ';font-style:normal;font-size:10px;color:var(--ink);margin-top:3px;letter-spacing:.04em}',
            P + '.h2n-ring-c span{font-family:' + MONO + ';font-size:7.5px;letter-spacing:.14em;text-transform:uppercase;color:#6b6357;margin-top:5px}',
            P + '.h2n-ring-steps .h2n-ring-c b{font-size:23px}',
            P + '.h2n-fluid-info{min-width:0;flex:1}',
            P + '.h2n-fluid-big{display:flex;align-items:baseline;gap:5px;font-family:' + MONO + ';color:var(--ink);line-height:1}',
            P + '.h2n-fluid-big b{font-size:25px;font-weight:600;letter-spacing:-.02em}',
            P + '.h2n-fluid-big span{font-size:10px;color:#6b6357;letter-spacing:.06em}',
            P + '.h2n-fluid-hint{font-family:' + SANS + ';font-size:11.5px;font-weight:500;color:#6b6357;margin-top:5px;line-height:1.35}',
            P + '.h2n-fluid-goal{font-family:' + MONO + ';font-size:8.5px;line-height:1.55;letter-spacing:.045em;color:var(--ink);margin-top:5px;text-transform:uppercase}',
            P + '.h2n-fluid-acts{display:flex;gap:8px;margin-top:14px}',
            P + '.h2n-fluid-btn{flex:1 1 0;min-width:0;min-height:46px;display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 8px;border-radius:14px;font-family:' + MONO + ';font-size:10px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:border-color .2s ease,background .2s ease,transform .12s ease,box-shadow .2s ease}',
            P + '.h2n-fluid-btn svg{width:15px;height:15px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}',
            P + '.h2n-fluid-btn.minus{border:1px solid rgba(44,40,34,.14);background:rgba(28,26,22,.035);color:#464036}',
            P + '.h2n-fluid-btn.minus:hover{border-color:rgba(42,38,32,.4);background:rgba(42,38,32,.08);color:var(--ink)}',
            P + '.h2n-fluid-btn.plus{border:1px solid rgba(42,38,32,.55);background:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 55%,#dbd7dd 100%);color:#e9e2d5;box-shadow:0 8px 22px rgba(42,38,32,.17),inset 0 1px 0 rgba(28,26,22,.45)}',
            P + '.h2n-fluid-btn.plus:hover{background:linear-gradient(180deg,#dbd7dd 0%,#dbd7dd 55%,#dbd7dd 100%)}',
            P + '.h2n-fluid-btn:active{transform:scale(.985)}',
            P + '.h2n-fluid-btn:disabled{opacity:.36;cursor:default;box-shadow:none}',
            P + '.h2n-fluid-btn:focus-visible{outline:2px solid rgba(42,38,32,.8);outline-offset:2px}',
            /* ---- недельные столбики ---- */
            P + '.h2n-week{margin-top:15px;padding-top:12px;border-top:1px solid rgba(44,40,34,.065)}',
            P + '.h2n-week-h{display:flex;justify-content:space-between;align-items:center;gap:8px;font-family:' + MONO + ';font-size:8px;letter-spacing:.12em;text-transform:uppercase;color:#6b6357;margin-bottom:8px}',
            P + '.h2n-week-h b{font-weight:500;color:var(--ink)}',
            P + '.h2n-week-bars{display:flex;align-items:flex-end;gap:6px;height:64px}',
            P + '.h2n-wbar{display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:5px;flex:1 1 0;min-width:0;height:100%}',
            P + '.h2n-wbar-track{width:100%;flex:1;display:flex;align-items:flex-end;justify-content:center;border-radius:6px;background:linear-gradient(180deg,rgba(28,26,22,.015),rgba(28,26,22,.04));overflow:hidden;min-height:34px}',
            P + '.h2n-wbar-track i{display:block;width:56%;max-width:16px;min-height:2px;border-radius:4px 4px 2px 2px;background:linear-gradient(180deg,#dbd7dd,#35332d);opacity:.62;transition:height .4s ease}',
            P + '.h2n-wbar-l{font-family:' + MONO + ';font-size:7.5px;letter-spacing:.06em;color:#6b6357;line-height:1;flex:none}',
            P + '.h2n-wbar.today .h2n-wbar-l{color:var(--ink)}',
            P + '.h2n-wbar.today .h2n-wbar-track{background:linear-gradient(180deg,rgba(42,38,32,.05),rgba(42,38,32,.11))}',
            P + '.h2n-wbar.today .h2n-wbar-track i{background:linear-gradient(180deg,#dbd7dd,#dbd7dd);opacity:1;box-shadow:0 0 10px rgba(42,38,32,.28)}',
            P + '.h2n-wbar.done .h2n-wbar-track i{opacity:.9}',
            P + '.h2n-wbar.zero .h2n-wbar-track i{opacity:.2;background:#6b6357}',
            P + '.h2n-fluid-note{margin-top:11px;font-family:' + SANS + ';font-size:10px;line-height:1.55;color:#6b6357}',
            /* ---- шаги и статистика ---- */
            P + '.h2n-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin-top:14px}',
            P + '.h2n-stat{padding:10px 8px 9px;border-radius:13px;border:1px solid rgba(44,40,34,.07);background:linear-gradient(165deg,rgba(28,26,22,.032),rgba(28,26,22,.008));min-width:0}',
            P + '.h2n-stat b{display:block;font-family:' + MONO + ';font-size:15px;font-weight:600;color:var(--ink);line-height:1.15;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            P + '.h2n-stat span{display:block;margin-top:4px;font-family:' + MONO + ';font-size:7.5px;letter-spacing:.11em;color:#6b6357;text-transform:uppercase;line-height:1.35}',
            P + '.h2n-step-form{margin-top:14px;padding-top:12px;border-top:1px solid rgba(44,40,34,.065)}',
            P + '.h2n-step-label{display:block;font-family:' + MONO + ';font-size:8px;letter-spacing:.13em;color:#6b6357;text-transform:uppercase;margin-bottom:7px}',
            P + '.h2n-step-row{display:flex;align-items:stretch;gap:6px}',
            P + '.h2n-step-inp{flex:1 1 auto;min-width:0;width:100%;height:44px;padding:0 11px;border-radius:12px;border:1px solid rgba(42,38,32,.24);background:rgba(248,244,235,.45);color:var(--ink);font-family:' + MONO + ';font-size:17px;font-weight:600;letter-spacing:.01em;outline:none;transition:border-color .2s ease,box-shadow .2s ease;-moz-appearance:textfield;appearance:textfield}',
            P + '.h2n-step-inp::-webkit-outer-spin-button,' + P + '.h2n-step-inp::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}',
            P + '.h2n-step-inp::placeholder{color:rgba(107,99,87,.45)}',
            P + '.h2n-step-inp:focus{border-color:rgba(42,38,32,.65);box-shadow:0 0 0 3px rgba(42,38,32,.1)}',
            P + '.h2n-chipbtn{flex:none;min-width:46px;height:44px;padding:0 8px;border-radius:12px;border:1px solid rgba(42,38,32,.22);background:rgba(42,38,32,.06);color:var(--ink);font-family:' + MONO + ';font-size:10.5px;font-weight:600;letter-spacing:.02em;cursor:pointer;white-space:nowrap;-webkit-tap-highlight-color:transparent;transition:border-color .2s ease,background .2s ease,transform .12s ease}',
            P + '.h2n-chipbtn:hover{border-color:rgba(42,38,32,.45);background:rgba(42,38,32,.12);color:var(--ink)}',
            P + '.h2n-chipbtn:active{transform:scale(.96)}',
            P + '.h2n-chipbtn:focus-visible{outline:2px solid rgba(42,38,32,.8);outline-offset:2px}',
            /* ---- питание: сводка калорий ---- */
            P + '.h2n-kcal{padding:16px 15px 14px}',
            P + '.h2n-kcal-top{display:flex;align-items:baseline;justify-content:space-between;gap:10px;flex-wrap:wrap}',
            P + '.h2n-kcal-big{display:flex;align-items:baseline;gap:6px;font-family:' + MONO + ';line-height:1;color:var(--ink);min-width:0}',
            P + '.h2n-kcal-big b{font-size:28px;font-weight:600;letter-spacing:-.02em}',
            P + '.h2n-kcal-big span{font-family:' + SANS + ';font-size:10.5px;color:#6b6357;white-space:nowrap}',
            P + '.h2n-kcal-norm{font-family:' + MONO + ';font-size:8.5px;letter-spacing:.1em;color:var(--ink);text-transform:uppercase;white-space:nowrap}',
            P + '.h2n-kcal-norm b{font-weight:600;color:var(--ink);margin:0 2px}',
            P + '.h2n-kcal-bar{height:6px;margin-top:11px;border-radius:999px;background:rgba(28,26,22,.065);overflow:hidden}',
            P + '.h2n-kcal-bar i{display:block;height:100%;border-radius:inherit;background:linear-gradient(90deg,#35332d,#dbd7dd);box-shadow:0 0 10px rgba(42,38,32,.3);transition:width .35s ease}',
            P + '.h2n-kcal-foot{display:flex;justify-content:space-between;gap:8px;margin-top:8px;font-family:' + SANS + ';font-size:10.5px;line-height:1.45;color:#6b6357;flex-wrap:wrap}',
            P + '.h2n-kcal-foot b{font-family:' + MONO + ';font-weight:500;color:var(--ink)}',
            P + '.h2n-calhead{display:flex;align-items:center;gap:10px;margin:2px 3px 10px;padding-top:2px}',
            P + '.h2n-calhead span{font-family:' + MONO + ';font-size:8.5px;letter-spacing:.16em;text-transform:uppercase;color:var(--ink);white-space:nowrap}',
            P + '.h2n-calhead-line{flex:1;height:1px;background:linear-gradient(90deg,rgba(42,38,32,.28),transparent)}',
            /* ---- анимация инфографической фигуры ---- */
            '@keyframes h2nFigSweep{0%{transform:translateY(-30px)}100%{transform:translateY(310px)}}',
            P + '.h2n-fig-sweep{animation:h2nFigSweep 7s linear infinite}',
            '@keyframes h2nFigScan{0%,100%{opacity:.72}50%{opacity:1}}',
            P + '.h2n-fig-scan{animation:h2nFigScan 6s ease-in-out infinite}',
            '@keyframes h2nFigHeart{0%,100%{transform:scale(1)}10%{transform:scale(1.1)}20%{transform:scale(1)}30%{transform:scale(1.06)}42%{transform:scale(1)}}',
            P + '.h2n-fig-heart{transform-box:view-box;transform-origin:104px 92px;animation:h2nFigHeart 2.4s ease-in-out infinite}',
            '@keyframes h2nFigBrain{0%,100%{opacity:.86}50%{opacity:1}}',
            P + '.h2n-fig-brain{animation:h2nFigBrain 4.2s ease-in-out infinite}',
            '@keyframes h2nFigDrop{0%{opacity:0;transform:translateY(-5px)}25%{opacity:.85}70%{opacity:.7}100%{opacity:0;transform:translateY(12px)}}',
            P + '.h2n-drop{animation:h2nFigDrop 3.8s ease-in-out infinite}',
            P + '.h2n-drop2{animation-delay:1.3s}',
            P + '.h2n-drop3{animation-delay:2.5s}',
            '@keyframes h2nFigEcg{from{stroke-dashoffset:170}to{stroke-dashoffset:0}}',
            P + '.h2n-fig-ecg{stroke-dasharray:170;animation:h2nFigEcg 3.2s linear infinite}',
            '@keyframes h2nStarTwinkle{0%,100%{opacity:.45}50%{opacity:1}}',
            P + '.h2n-star{animation:h2nStarTwinkle 3.4s ease-in-out infinite}',
            P + '.h2n-star2{animation-delay:1.6s}',
            /* ---- адаптив 360px и меньше ---- */
            '@media (max-width:380px){' +
                P + '.h2n-hero{grid-template-columns:clamp(112px,40%,132px) minmax(0,1fr);gap:2px 8px}' +
                P + '.h2n-hero-title{font-size:20px}' +
                P + '.h2n-hero-sub{font-size:10.5px;margin-top:6px}' +
                P + '.h2n-hero-priv{margin-top:7px;font-size:7.5px}' +
                P + '.h2n-nav{gap:5px}' +
                P + '.h2n-nav-tile{min-height:64px;padding:9px 2px 7px;gap:4px;border-radius:12px}' +
                P + '.h2n-nav-n{font-size:9.5px}' +
                P + '.h2n-nav-ic{width:25px;height:25px;border-radius:8px}' +
                P + '.h2n-nav-ic .h2n-ni{width:16px;height:16px}' +
                P + '.h2n-sechead-t{font-size:18px}' +
                P + '.h2n-ring{flex-basis:106px;width:106px;height:106px}' +
                P + '.h2n-ring-c b{font-size:25px}' +
                P + '.h2n-ring-steps .h2n-ring-c b{font-size:20px}' +
                P + '.h2n-fluid-main{gap:10px}' +
                P + '.h2n-fluid-big b{font-size:22px}' +
                P + '.h2n-stat b{font-size:13.5px}' +
                P + '.h2n-fluid-btn{font-size:9.5px;letter-spacing:.05em;min-height:44px}' +
                P + '.h2n-chipbtn{min-width:42px;padding:0 6px;font-size:10px}' +
                P + '.h2n-kcal-big b{font-size:25px}' +
            '}',
            '@media (max-width:340px){' +
                P + '.h2n-nav-n{font-size:8.8px}' +
                P + '.h2n-step-row{flex-wrap:wrap}' +
                P + '.h2n-step-inp{flex:1 1 100%}' +
                P + '.h2n-chipbtn{flex:1 1 0}' +
            '}',
            /* ==============================================================
               ПОЛЕВАЯ ПРАВКА «ЗДОРОВЬЕ»: бумага, чернила, терракота.
               Плоские плитки-указатели, серифные заголовки, прибор без
               свечения. Только оформление — логика и разметка не тронуты.
               ============================================================== */
            P + '.h2-card.h2n-hub{padding:14px 12px 12px;background:#faf7ef;border:1px solid #cfc4b0;border-radius:4px}',
            P + '.h2-card.h2n-hub::after{display:none}',
            P + '.h2n-hero{gap:4px 12px}',
            P + '.h2n-hero-k{gap:7px;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:8.5px;font-weight:600;letter-spacing:.22em;color:var(--ink)}',
            P + '.h2n-hero-dot{width:5px;height:5px;border-radius:0;background:var(--ink);box-shadow:none}',
            P + '.h2n-hero-title{margin:8px 0 0;font-family:"Literata",Georgia,"Times New Roman",serif;font-size:clamp(21px,5.8vw,27px);font-weight:500;line-height:1.05;letter-spacing:-.015em;color:#1e1b16}',
            P + '.h2n-hero-title em{display:block;font-style:italic;font-weight:500;letter-spacing:-.01em;background:none;-webkit-background-clip:border-box;background-clip:border-box;color:var(--ink);-webkit-text-fill-color:var(--ink);padding-right:.08em}',
            P + '.h2n-hero-sub{margin:8px 0 0;font-family:"Golos Text",system-ui,sans-serif;font-size:11.5px;line-height:1.5;color:#443e35;max-width:30ch}',
            P + '.h2n-hero-priv{gap:6px;margin-top:9px;font-family:"Golos Text",system-ui,sans-serif;font-size:9px;line-height:1.5;letter-spacing:0;color:#6f6759}',
            P + '.h2n-hero-priv svg{stroke:var(--ink);width:10px;height:10px}',
            /* ---- 8 плиток: плоские карточки-указатели ---- */
            P + '.h2n-nav{gap:7px}',
            P + '.h2n-nav-tile{gap:6px;min-height:72px;padding:11px 3px 9px;border-radius:3px;border:1px solid #ddd2be;background:#faf7ef;color:#443e35;font-family:"Golos Text",system-ui,sans-serif;cursor:pointer;-webkit-tap-highlight-color:transparent;transition:border-color .2s ease,background .2s ease,color .2s ease}',
            P + '.h2n-nav-tile:hover{border-color:#c2b49c;background:#f5efe2;color:#1e1b16}',
            P + '.h2n-nav-tile:active{transform:none}',
            P + '.h2n-nav-tile:focus-visible{outline:2px solid #dbd7dd;outline-offset:2px}',
            P + '.h2n-nav-ic{width:28px;height:28px;border-radius:2px;border:1px solid #e0d5c1;background:#f5efe2;color:var(--ink)}',
            P + '.h2n-ni{width:17px;height:17px}',
            P + '.h2n-nav-n{font-family:"Golos Text",system-ui,sans-serif;font-size:10.5px;font-weight:500;line-height:1.2;letter-spacing:0;color:inherit}',
            P + '.h2n-nav-tile.on{border-color:var(--ink);background:#f4e7dd;color:#35332d;box-shadow:none;animation:none}',
            P + '.h2n-nav-tile.on .h2n-nav-ic{border-color:var(--ink);background:#faf7ef;color:var(--ink);box-shadow:none}',
            P + '.h2n-nav-tile.on .h2n-nav-n{font-weight:600}',
            P + '.h2n-nav-tile.on::after{content:"";position:absolute;left:0;right:0;bottom:0;height:2px;border-radius:0;background:var(--ink);box-shadow:none}',
            /* ---- заголовок раздела ---- */
            P + '.h2n-sechead{align-items:center;gap:11px;margin:6px 2px 12px;padding:0 2px}',
            P + '.h2n-sechead-ic{width:36px;height:36px;border-radius:50%;border:1px solid #dbd7dd;background:#faf7ef;color:var(--ink);box-shadow:none}',
            P + '.h2n-sechead-k{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:8px;font-weight:600;line-height:1.5;letter-spacing:.17em;color:var(--ink)}',
            P + '.h2n-sechead-k i{opacity:.5;padding:0 3px}',
            P + '.h2n-sechead-t{margin-top:2px;font-family:"Literata",Georgia,"Times New Roman",serif;font-size:22px;font-weight:500;line-height:1.15;letter-spacing:-.01em;color:#1e1b16}',
            P + '.h2n-sechead-d{margin-top:3px;font-family:"Golos Text",system-ui,sans-serif;font-size:11.5px;line-height:1.5;color:#6f6759;max-width:46ch}',
            /* ---- кольцо и карточка воды/шагов/калорий ---- */
            P + '.h2n-ring-bg{stroke:#e2d8c5;stroke-width:6.5}',
            P + '.h2n-ring-fg{stroke-width:6.5;stroke-linecap:butt;filter:none}',
            P + '.h2n-ring-c b{font-family:"Literata",Georgia,"Times New Roman",serif;font-size:30px;font-weight:500;letter-spacing:-.02em;color:#1e1b16;line-height:1}',
            P + '.h2n-ring-c i{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-style:normal;font-size:9.5px;color:#6f6759;margin-top:4px;letter-spacing:.06em}',
            P + '.h2n-ring-c span{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:7px;letter-spacing:.16em;text-transform:uppercase;color:#6f6759;margin-top:6px}',
            P + '.h2n-ring-steps .h2n-ring-c b{font-size:22px}',
            P + '.h2n-fluid-big{gap:6px;font-family:"Literata",Georgia,"Times New Roman",serif;color:#1e1b16}',
            P + '.h2n-fluid-big b{font-family:"Literata",Georgia,"Times New Roman",serif;font-size:27px;font-weight:500;letter-spacing:-.01em}',
            P + '.h2n-fluid-big span{font-family:"Golos Text",system-ui,sans-serif;font-size:10.5px;color:#6f6759;letter-spacing:.01em}',
            P + '.h2n-fluid-hint{font-family:"Golos Text",system-ui,sans-serif;font-size:11.5px;font-weight:400;color:#443e35;margin-top:5px}',
            P + '.h2n-fluid-goal{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:8px;font-weight:500;line-height:1.55;letter-spacing:.1em;color:var(--ink);margin-top:6px}',
            P + '.h2n-fluid-acts{gap:8px;margin-top:14px}',
            P + '.h2n-fluid-btn{min-height:42px;border-radius:2px;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:9px;font-weight:700;letter-spacing:.14em;padding:0 8px}',
            P + '.h2n-fluid-btn.minus{border:1px solid #cfc4b0;background:#faf7ef;color:#443e35}',
            P + '.h2n-fluid-btn.minus:hover{border-color:var(--ink);background:#f5efe2;color:var(--ink)}',
            P + '.h2n-fluid-btn.plus{border:1px solid #dbd7dd;background:var(--ink);color:#faf7ef;box-shadow:none}',
            P + '.h2n-fluid-btn.plus:hover{border-color:#35332d;background:#35332d;color:#faf7ef}',
            P + '.h2n-fluid-btn:disabled{opacity:.38;box-shadow:none}',
            P + '.h2n-fluid-btn:focus-visible{outline:2px solid #dbd7dd;outline-offset:2px}',
            /* ---- недельные столбики ---- */
            P + '.h2n-week{margin-top:14px;padding-top:11px;border-top:1px solid #ded5c3}',
            P + '.h2n-week-h{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:7.5px;letter-spacing:.14em;color:#6f6759;margin-bottom:8px}',
            P + '.h2n-week-h b{font-weight:600;color:var(--ink)}',
            P + '.h2n-wbar-track{border-radius:0;background:#f3eee2;min-height:34px}',
            P + '.h2n-wbar-track i{border-radius:0;background:var(--ink);opacity:.55}',
            P + '.h2n-wbar-l{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:7.5px;letter-spacing:.06em;color:#6b6357}',
            P + '.h2n-wbar.today .h2n-wbar-l{color:var(--ink)}',
            P + '.h2n-wbar.today .h2n-wbar-track{background:#f4e7dd}',
            P + '.h2n-wbar.today .h2n-wbar-track i{background:var(--ink);opacity:1;box-shadow:none}',
            P + '.h2n-wbar.done .h2n-wbar-track i{opacity:.85}',
            P + '.h2n-wbar.zero .h2n-wbar-track i{opacity:.25;background:#9a907e}',
            P + '.h2n-fluid-note{margin-top:10px;font-family:"Golos Text",system-ui,sans-serif;font-size:10px;line-height:1.55;color:#6f6759}',
            /* ---- статистика, форма шагов ---- */
            P + '.h2n-stats{gap:7px;margin-top:14px}',
            P + '.h2n-stat{padding:10px 9px 9px;border-radius:2px;border:1px solid #e0d7c5;background:#f5f0e4}',
            P + '.h2n-stat b{font-family:"Literata",Georgia,"Times New Roman",serif;font-size:19px;font-weight:500;color:#1e1b16;line-height:1.1;letter-spacing:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
            P + '.h2n-stat span{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:7px;letter-spacing:.12em;color:#6f6759;margin-top:5px}',
            P + '.h2n-step-form{margin-top:14px;padding-top:12px;border-top:1px solid #ded5c3}',
            P + '.h2n-step-label{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:8px;letter-spacing:.14em;color:#6f6759;margin-bottom:7px}',
            P + '.h2n-step-inp{height:42px;border-radius:2px;border:1px solid #cfc4b0;background:#faf7ef;color:#1e1b16;font-family:"Literata",Georgia,"Times New Roman",serif;font-size:19px;font-weight:500}',
            P + '.h2n-step-inp:focus{border-color:var(--ink);box-shadow:none}',
            P + '.h2n-step-inp::placeholder{color:#9a907e;font-family:"Golos Text",system-ui,sans-serif;font-size:13px;font-weight:400}',
            P + '.h2n-chipbtn{height:42px;border-radius:2px;border:1px solid #cfc4b0;background:#faf7ef;color:#443e35;font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:9.5px;font-weight:600;letter-spacing:.06em}',
            P + '.h2n-chipbtn:hover{border-color:var(--ink);background:#f5efe2;color:var(--ink)}',
            /* ---- сводка калорий ---- */
            P + '.h2n-kcal{padding:16px 15px 14px}',
            P + '.h2n-kcal-big{gap:6px;font-family:"Literata",Georgia,"Times New Roman",serif;color:#1e1b16}',
            P + '.h2n-kcal-big b{font-family:"Literata",Georgia,"Times New Roman",serif;font-size:30px;font-weight:500;letter-spacing:-.01em}',
            P + '.h2n-kcal-big span{font-family:"Golos Text",system-ui,sans-serif;font-size:10.5px;color:#6f6759}',
            P + '.h2n-kcal-norm{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:8px;letter-spacing:.12em;color:#6f6759}',
            P + '.h2n-kcal-norm b{font-weight:600;color:#1e1b16}',
            P + '.h2n-kcal-bar{height:4px;margin-top:11px;border-radius:0;background:rgba(30,27,22,.10)}',
            P + '.h2n-kcal-bar i{border-radius:0;background:var(--ink);box-shadow:none}',
            P + '.h2n-kcal-foot{gap:8px;margin-top:8px;font-family:"Golos Text",system-ui,sans-serif;font-size:10.5px;line-height:1.45;color:#6f6759}',
            P + '.h2n-kcal-foot b{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-weight:500;color:#6f6759}',
            P + '.h2n-calhead{margin:2px 3px 10px;padding-top:2px}',
            P + '.h2n-calhead span{font-family:"JetBrains Mono",ui-monospace,Consolas,monospace;font-size:8px;letter-spacing:.18em;color:var(--ink)}',
            P + '.h2n-calhead-line{display:none}',
            /* ---- старые карточки подразделов: гасим фоновые градиенты/свечение ---- */
            '#view-health .cal-card.cal{background:#faf7ef !important;border:1px solid #cfc4b0 !important;border-radius:4px !important}',
            '#view-health .cal-tab{border-radius:2px !important}',
            '#view-health .cal-tab.on{background:#f4e7dd !important;border-color:var(--ink) !important;color:#35332d !important;box-shadow:none !important}',
            '#view-health .t-panel{background-image:none !important}',
            '#view-health #health2-panel .h2q-tile{background:#faf7ef;border:1px solid #cfc4b0;border-radius:3px}',
            '#view-health #health2-panel .h2q-tile:hover{background:#f5efe2;border-color:var(--ink)}',
            '#view-health #health2-panel .h2q-sym{background:#faf7ef;border:1px solid #d6cbb7;border-radius:2px}',
            '#view-health #health2-panel .h2q-sym:hover{border-color:var(--ink);color:#35332d}',
            '#view-health #health2-panel .h2q-sym.on{background:#f4e7dd;border-color:var(--ink);color:#35332d;box-shadow:none}',
            '#view-health #health2-panel .h2q-sym.dng{border-color:#c9a79c}',
            '#view-health #health2-panel .h2q-sym.on.dng{background:#f0d9d0;border-color:#35332d;color:#35332d;box-shadow:none}',
            '#view-health #health2-panel .h2-btn-main{border-color:var(--ink);background:var(--ink);color:#faf7ef;border-radius:2px;box-shadow:none}',
            '#view-health #health2-panel .h2-btn-main::after{display:none;content:none;animation:none}',
            '#view-health #health2-panel .h2-btn-main:hover{border-color:#35332d;background:#35332d;color:#faf7ef}',
            '#view-health #health2-panel .h2-problem{background:#f5f0e4;border-color:#d9b3a6}',
            '#view-health .lung-fill{background:var(--ink) !important;background-image:none !important}',
            '#view-health .lung-ticks{background-image:none !important}',
            '#view-health #mood-panel .mood-card{border:1px solid #cfc4b0;border-radius:4px;background:#faf7ef;box-shadow:none}',
            '#view-health #mood-panel .mood-big{border:1px solid #d6cbb7;border-radius:3px;background:#f5f0e4;box-shadow:none}',
            '#view-health #mood-panel .mood-scale-btn{border:1px solid #d6cbb7;border-radius:2px;background:#faf7ef}',
            '#view-health #mood-panel .mood-scale-btn:hover{border-color:var(--ink);background:#f5efe2;color:#1e1b16}',
            '#view-health #mood-panel .mood-scale-btn.sel{border-color:var(--ink);background:#f4e7dd;color:#35332d;box-shadow:none}',
            '#view-health #mood-panel .mood-scale-btn.sel[data-band="low"]{border-color:#35332d;background:#e9edee;color:#35332d;box-shadow:none}',
            '#view-health #mood-panel .mood-scale-btn.sel[data-band="high"]{border-color:#6b7f5c;background:#e9ece1;color:#46583b;box-shadow:none}',
            '#view-health #mood-panel .mood-save{border:1px solid #dbd7dd;border-radius:2px;background:var(--ink);color:#faf7ef;box-shadow:none}',
            '#view-health #mood-panel .mood-save:hover{border-color:#35332d;background:#35332d}',
            '#view-health #mood-panel .mood-analytics{border:1px solid #e0d7c5;border-radius:2px;background:#f5f0e4}',
            '#view-health #slp-card.slp-card{border:1px solid #cfc4b0;border-radius:4px;background:#faf7ef}',
            '#view-health .slp-btn{border:1px solid #dbd7dd;border-radius:2px;background:var(--ink);color:#faf7ef;box-shadow:none;min-height:44px}',
            '#view-health .slp-btn:hover{border-color:#35332d;background:#35332d}',
            '#view-health .slp-btn:active{background:#35332d}',
            '#view-health #ppg-card.ppg-card{border:1px solid #cfc4b0;border-radius:4px;background:#faf7ef}',
            '#view-health #ppg-card.ppg-card::before{display:none}',
            /* ---- адаптив: те же правила после базовых, чтобы не перебить узкий экран ---- */
            '@media (max-width:380px){' +
                P + '.h2n-hero-title{font-size:22px}' +
                P + '.h2n-hero-sub{font-size:10.5px;margin-top:6px}' +
                P + '.h2n-hero-priv{margin-top:7px;font-size:8px}' +
                P + '.h2n-nav{gap:5px}' +
                P + '.h2n-nav-tile{min-height:66px;padding:9px 2px 8px;gap:5px;border-radius:3px}' +
                P + '.h2n-nav-n{font-size:9.5px}' +
                P + '.h2n-nav-ic{width:25px;height:25px;border-radius:2px}' +
                P + '.h2n-nav-ic .h2n-ni{width:16px;height:16px}' +
                P + '.h2n-sechead-t{font-size:19px}' +
                P + '.h2n-ring-c b{font-size:25px}' +
                P + '.h2n-ring-steps .h2n-ring-c b{font-size:20px}' +
                P + '.h2n-fluid-big b{font-size:22px}' +
                P + '.h2n-stat b{font-size:15px}' +
                P + '.h2n-fluid-btn{font-size:8.5px;letter-spacing:.1em;min-height:42px}' +
                P + '.h2n-chipbtn{font-size:9.5px}' +
                P + '.h2n-kcal-big b{font-size:25px}' +
            '}'
        ];
        return css.join("\n");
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
            go: h2LiveGoCompat,
            select: h2GoTab,
            water: waterGlasses,
            bumpWater: bumpWater,
            calories: caloriesVals,
            GLASS_ML: GLASS_ML,
            GLASS_GOAL: GLASS_GOAL
        }
    };

    try {
        buildSymptoms();
        svBuildInfo();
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
