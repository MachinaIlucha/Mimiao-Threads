import { FORMAT_LIMITS, type Format } from '../../shared/formats';
import { OPENINGS, ENDINGS, OPENING_RULES, ENDING_RULES, type Opening, type Ending } from '../../server/domain/patterns';

export interface BriefSpec { format: Format; opening: Opening; ending: Ending }

const OPEN: Record<Opening, string> = { retold: 'Репетиторка розповіла: ', address: 'Репетитори, ', quote: '«Можна сьогодні без домашки?» ', number: '300 гривень за заняття. ', question: 'Як ви це робите? ', statement: 'Учень прийшов без зошита. ' };
const END: Record<Ending, string> = { agree: '\n\nЗгодні?', binary: '\n\nВи б погодились чи відмовили?', question: '\n\nЯк у вас це працює?', statement: '\n\nТак і домовились.' };
const FILLERS = [
 'Зошит лежав на підвіконні ще з понеділка.','Чай на кухні давно охолов, а годинник показував шосту.','Сусідський пес гавкав під вікном цілий вечір.','Портфель важив більше, ніж сама дитина.','На полиці стояли словники в синіх обкладинках.','Автобус запізнився на двадцять хвилин через ремонт мосту.','У класі пахло фарбою після літнього ремонту.','Олівці закінчились саме перед контрольною.','Батарея ледь гріла, тож усі сиділи в светрах.','Мама принесла домашнє печиво в паперовому пакеті.','На дошці лишилась формула з учорашнього уроку.','Телефон вібрував у кишені кожні п\'ять хвилин.','Груша за вікном уже скинула все листя.','Конспект був заповнений трьома різними ручками.','Ліфт знову не працював, тож довелось іти пішки.','Дощ почався рівно о четвертій і не вщухав.','Хлопець приніс гітару, хоча урок був з хімії.','На столі лежала мапа Європи з олівцевими позначками.','Принтер зажував останній аркуш із завданнями.','Сестра чекала в коридорі з морозивом у руках.','Календар на стіні досі показував вересень.','Ноутбук розрядився посеред пояснення дробів.','Кава в термосі виявилась без цукру.','Дівчинка намалювала кота на полях підручника.','Вітер розкидав аркуші по всьому подвір\'ю.','Сходи пахли свіжим хлібом із пекарні внизу.','Годинник у вітальні відставав на десять хвилин.','Брат увімкнув мультики на повну гучність.','Кошик із яблуками стояв просто біля дверей.','Над містом висів густий туман з самого ранку.','Шнурки на кедах розв\'язувались щокроку.','Фломастер засох якраз на останньому слові.','Трамвай гримів так, що заглушав розмову.','Пачка стікерів закінчилась ще до обіду.','Кімнатна рослина тягнулась до єдиного вікна.','Навушники заплутались у рюкзаку в тугий вузол.','Сніданок довелось їсти просто в маршрутці.','Лампа над столом блимала через стару проводку.','Велосипед стояв прикутий біля входу до бібліотеки.','Сир у бутерброді виявився з перцем чилі.',
];

/** Reads the requested format, opening and ending out of a writer input object. */
export function briefSpec(input: any): BriefSpec {
  return {
    format: input.brief.format as Format,
    opening: OPENINGS.find(o => OPENING_RULES[o] === input.brief.opening)!,
    ending: ENDINGS.find(e => ENDING_RULES[e] === input.brief.ending)!,
  };
}

/** A valid Ukrainian post text for the spec; different n and variant give different bodies. Throws rather than producing an invalid text. */
export function textFor(spec: BriefSpec, n: number, variant: 'A' | 'B'): string {
  const open = OPEN[spec.opening], end = END[spec.ending], limits = FORMAT_LIMITS[spec.format];
  const key = n * 2 + (variant === 'B' ? 1 : 0);
  const len = (t: string) => [...t].length;
  const emoji = ' \u{1F642}';
  const sentences: string[] = [];
  const build = () => {
    const paragraphs: string[] = [];
    let current = open.trimEnd();
    for (const s of sentences) {
      if (len(current + ' ' + s) + (paragraphs.length === 0 ? emoji.length : 0) > 220) { paragraphs.push(current); current = s; } else current += ' ' + s;
    }
    paragraphs.push(current);
    paragraphs[0] += emoji;
    return paragraphs.join('\n\n') + end;
  };
  for (let i = 0; len(build()) < limits.min; i++) sentences.push(FILLERS[(key * 3 + i) % FILLERS.length]);
  const text = build();
  if ([...text].length > limits.max) throw new Error(`Helper text of ${[...text].length} characters exceeds ${limits.max} for ${spec.format}`);
  return text;
}
