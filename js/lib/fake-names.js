// 🎭 Made-up names for Google Analytics (2026-12-28, the owner: "could you please use fake names for the players,
// the fake names should be representing the country where they are from"): Google Analytics sees each player as a
// code (js/app.js analyticsPlayerRef, "p3f9a2c1d"); each code gets a made-up name too, so its reports read "Giulia
// Romano beat Marco Bianchi" - a name from this device's country, never the player's own. js/app.js
// analyticsPlayerAlias keeps them (by the code, on this device only); js/analytics.js sends them beside the codes.
//
// The country: the device's time zone (where the table is) - Canada, Belgium and Switzerland by the language too
// (Québec's names or English Canada's, Flanders' or Wallonia's, Swiss German's, French or Italian); the app in
// Tagalog or Cantonese: the Philippines' or Hong Kong's names wherever the device is (the players' language says
// more than the clock). No time zone known: the device's language's region ("pt-BR"), then its language ("de"),
// then the United States'.
//
// A name: a first name (a man's or a woman's) and a family name - the family name first where the country says it
// so (China, Taiwan, Korea, Vietnam, Singapore, Hungary), its feminine form where the language has one (Greek,
// Polish, Czech, Russian: Papadopoulou, Kowalska, Nováková, Ivanova). Never a word of a name this device knows (a
// player called Marco: no Marco Rossi for anyone), no first name that is its family name, and no two players the
// same here.
//
// window.PMCFakeNames = { POOLS - each country's names (m, f: first names; last; lastF: the feminine forms; order
//   "lf": the family name first), countryOf({ timeZone, languages, appLanguage }) - the pool's key for a device
//   (each left out: this one's), pick({ pool, appLanguage, taken, avoid, rnd }) - a name: from that pool (left
//   out: this device's), none of `taken` (names given already), no word of `avoid` (names known), rnd() a number
//   in [0, 1) (left out: the browser's crypto), clashes(name, names) - true when it shares a word with one of them }
(function (root) {
  "use strict";
  // (each: 10 men's first names | 10 women's | 20 family names, "|" between - a name may have a space in it)
  var POOLS = {
    us: { m: "James|Michael|Tyler|Brandon|Justin|Kevin|Ryan|Jason|Dustin|Travis", f: "Emily|Ashley|Jessica|Megan|Brittany|Amanda|Lauren|Samantha|Courtney|Kayla",
      last: "Johnson|Williams|Brown|Miller|Davis|Wilson|Anderson|Taylor|Thomas|Moore|Jackson|Harris|Clark|Lewis|Walker|Hall|Young|Allen|Wright|Mitchell" },
    ca_en: { m: "Liam|Ethan|Owen|Logan|Connor|Nathan|Carter|Dylan|Brett|Graham", f: "Olivia|Emma|Chloe|Hannah|Avery|Brooke|Paige|Kaitlyn|Jenna|Morgan",
      last: "Smith|MacDonald|Campbell|Fraser|Thompson|Stewart|Robertson|McKenzie|Morrison|Henderson|Murray|Ferguson|MacLeod|Sinclair|Patterson|Reid|Grant|Hughes|Kennedy|Gallagher" },
    ca_fr: { m: "Étienne|Mathieu|Maxime|Jean-François|Sébastien|Alexandre|Olivier|Philippe|Guillaume|Simon", f: "Geneviève|Isabelle|Catherine|Marie-Ève|Véronique|Mélanie|Julie|Annie|Karine|Josée",
      last: "Tremblay|Gagnon|Roy|Côté|Bouchard|Gauthier|Morin|Lavoie|Fortin|Gagné|Ouellet|Pelletier|Bélanger|Lévesque|Bergeron|Leblanc|Paquette|Girard|Simard|Boucher" },
    gb: { m: "Oliver|Harry|Jack|George|Thomas|Callum|Jamie|Ben|Alfie|Owen", f: "Charlotte|Sophie|Amelia|Lucy|Ellie|Megan|Chloe|Holly|Hannah|Georgia",
      last: "Smith|Jones|Taylor|Evans|Davies|Wright|Walker|Roberts|Hughes|Edwards|Green|Hall|Wood|Harrison|Clarke|Turner|Cooper|Parker|Bennett|Shaw" },
    ie: { m: "Seán|Conor|Cian|Darragh|Oisín|Eoin|Pádraig|Ciarán|Fionn|Declan", f: "Aoife|Niamh|Siobhán|Ciara|Róisín|Sinéad|Orla|Caoimhe|Saoirse|Gráinne",
      last: "Murphy|Kelly|O'Sullivan|Walsh|O'Brien|Byrne|Ryan|O'Connor|O'Neill|Doyle|McCarthy|Gallagher|Doherty|Kennedy|Lynch|Quinn|Brennan|Daly|Nolan|Flanagan" },
    au: { m: "Jack|Lachlan|Cooper|Riley|Kane|Bailey|Hayden|Jarrah|Brodie|Darcy", f: "Matilda|Chloe|Isla|Ruby|Zoe|Sienna|Jessica|Tahlia|Mia|Kirra",
      last: "Smith|Jones|Williams|Brown|Wilson|Taylor|Kelly|Ryan|Thompson|White|Walker|Anderson|Harris|Robinson|King|Campbell|Clarke|Hughes|Murray|O'Brien" },
    nz: { m: "Nikau|Tama|Rawiri|Wiremu|Liam|Hamish|Lachie|Ethan|Finn|Mason", f: "Aroha|Mere|Ana|Hine|Olivia|Georgia|Sophie|Isla|Amelia|Ruby",
      last: "Smith|Wilson|Williams|Brown|Taylor|Ngata|Parata|Tipene|Walker|Harris|Clarke|Thompson|Robinson|Reid|Henare|Watson|Stewart|Rangi|Campbell|Paewai" },
    za: { m: "Sipho|Johan|Thabo|Pieter|Kagiso|Mandla|Ruan|Bongani|Dewald|Lwazi", f: "Thandiwe|Annelie|Lerato|Nomvula|Zanele|Refilwe|Marike|Ayanda|Palesa|Karabo",
      last: "Nkosi|Dlamini|van der Merwe|Botha|Mokoena|Ndlovu|Naidoo|Pretorius|Khumalo|Mahlangu|du Plessis|Mthembu|Steyn|Venter|Molefe|Zulu|Coetzee|Sithole|Jacobs|Mabaso" },
    fr: { m: "Julien|Thomas|Nicolas|Antoine|Romain|Hugo|Baptiste|Quentin|Florian|Théo", f: "Camille|Léa|Manon|Chloé|Clémence|Inès|Margaux|Pauline|Océane|Élodie",
      last: "Dubois|Lefebvre|Moreau|Laurent|Girard|Fournier|Mercier|Bonnet|Lambert|Fontaine|Rousseau|Vincent|Muller|Faure|André|Chevalier|Garnier|Leroy|Blanc|Gauthier" },
    be_fr: { m: "Maxime|Gilles|Cédric|Sébastien|Grégory|Arnaud|Benoît|Jérôme|Thibault|Quentin", f: "Amandine|Aurélie|Laetitia|Delphine|Sophie|Céline|Pauline|Virginie|Charlotte|Justine",
      last: "Dupont|Lambert|Dubois|Leclercq|Simon|Laurent|Lejeune|Renard|Hubert|Collard|Lemaire|Gilson|Dumont|Lecomte|François|Henrard|Jacquet|Michaux|Pirson|Goffin" },
    be_nl: { m: "Jens|Pieter|Wout|Bram|Thijs|Kobe|Arne|Stijn|Joris|Ruben", f: "Lotte|Lien|Ine|Sofie|Eline|Hanne|Liesbeth|Annelies|Femke|Elke",
      last: "Peeters|Janssens|Maes|Jacobs|Mertens|Willems|Claes|Goossens|Wouters|De Smet|Vermeulen|Van den Broeck|Hermans|Aerts|De Backer|Pauwels|Michiels|Lambrechts|Van Damme|Verstraete" },
    nl: { m: "Daan|Jeroen|Bram|Thijs|Sven|Ruben|Joost|Niels|Stijn|Wouter", f: "Sanne|Lotte|Femke|Anouk|Iris|Eva|Lieke|Marloes|Fleur|Esther",
      last: "de Jong|Jansen|de Vries|van den Berg|van Dijk|Bakker|Visser|Smit|Meijer|de Boer|Mulder|de Groot|Bos|Vos|Peters|Hendriks|van Leeuwen|Dekker|Brouwer|de Wit" },
    de: { m: "Lukas|Jonas|Felix|Maximilian|Tim|Niklas|Jan|Tobias|Florian|Philipp", f: "Anna|Lea|Laura|Julia|Sarah|Lena|Katharina|Hannah|Sophie|Johanna",
      last: "Müller|Schmidt|Schneider|Fischer|Weber|Meyer|Wagner|Becker|Schulz|Hoffmann|Schäfer|Koch|Bauer|Richter|Klein|Wolf|Schröder|Neumann|Schwarz|Zimmermann" },
    at: { m: "Lukas|David|Florian|Stefan|Matthias|Sebastian|Andreas|Simon|Fabian|Dominik", f: "Anna|Lena|Katharina|Julia|Sarah|Christina|Magdalena|Theresa|Verena|Johanna",
      last: "Gruber|Huber|Bauer|Wagner|Müller|Pichler|Steiner|Moser|Mayer|Hofer|Leitner|Berger|Fuchs|Eder|Fischer|Schmid|Winkler|Weber|Schwarz|Maier" },
    ch: { m: "Luca|Noah|Elias|Leon|Andrin|Reto|Urs|Beat|Jonas|Fabian", f: "Lea|Mia|Lina|Nina|Seraina|Corinne|Ursula|Sandra|Laura|Jana",
      last: "Müller|Meier|Schmid|Keller|Weber|Huber|Schneider|Steiner|Fischer|Gerber|Brunner|Baumann|Frei|Moser|Widmer|Wyss|Graf|Roth|Kälin|Zürcher" },
    es: { m: "Javier|Alejandro|Pablo|Sergio|Álvaro|Daniel|Adrián|Raúl|Iker|Jorge", f: "Lucía|María|Laura|Marta|Paula|Carmen|Elena|Cristina|Nerea|Irene",
      last: "García|Fernández|González|Rodríguez|López|Martínez|Sánchez|Pérez|Gómez|Ruiz|Hernández|Jiménez|Díaz|Moreno|Muñoz|Álvarez|Romero|Navarro|Torres|Domínguez" },
    pt: { m: "João|Tiago|Rui|Diogo|Miguel|Gonçalo|Pedro|Nuno|André|Duarte", f: "Beatriz|Inês|Mariana|Catarina|Sofia|Rita|Joana|Leonor|Margarida|Carolina",
      last: "Silva|Santos|Ferreira|Pereira|Oliveira|Costa|Rodrigues|Martins|Sousa|Fernandes|Gonçalves|Gomes|Lopes|Marques|Alves|Almeida|Ribeiro|Pinto|Carvalho|Teixeira" },
    it: { m: "Marco|Luca|Alessandro|Matteo|Davide|Lorenzo|Andrea|Simone|Riccardo|Stefano", f: "Giulia|Chiara|Francesca|Sara|Martina|Elena|Valentina|Federica|Alessia|Silvia",
      last: "Rossi|Russo|Ferrari|Esposito|Bianchi|Romano|Colombo|Ricci|Marino|Greco|Bruno|Gallo|Conti|De Luca|Costa|Giordano|Mancini|Rizzo|Lombardi|Moretti" },
    gr: { m: "Giorgos|Dimitris|Nikos|Kostas|Giannis|Panagiotis|Christos|Vasilis|Thanasis|Stavros", f: "Maria|Eleni|Katerina|Sofia|Despina|Georgia|Ioanna|Anastasia|Dimitra|Vasiliki",
      last: "Papadopoulos|Papadakis|Georgiou|Nikolaou|Ioannou|Pappas|Oikonomou|Vlachos|Karagiannis|Makris|Antoniou|Dimitriou|Christodoulou|Konstantinidis|Alexiou|Theodorou|Michailidis|Angelopoulos|Panagiotou|Stavrou",
      lastF: "Papadopoulou|Papadaki|Georgiou|Nikolaou|Ioannou|Pappa|Oikonomou|Vlachou|Karagianni|Makri|Antoniou|Dimitriou|Christodoulou|Konstantinidou|Alexiou|Theodorou|Michailidou|Angelopoulou|Panagiotou|Stavrou" },
    pl: { m: "Jakub|Kacper|Michał|Piotr|Tomasz|Łukasz|Mateusz|Paweł|Krzysztof|Bartosz", f: "Anna|Zuzanna|Katarzyna|Magdalena|Agnieszka|Aleksandra|Natalia|Monika|Joanna|Karolina",
      last: "Nowak|Kowalski|Wiśniewski|Wójcik|Kowalczyk|Kamiński|Lewandowski|Zieliński|Szymański|Woźniak|Dąbrowski|Kozłowski|Jankowski|Mazur|Kwiatkowski|Krawczyk|Piotrowski|Grabowski|Nowakowski|Pawłowski",
      lastF: "Nowak|Kowalska|Wiśniewska|Wójcik|Kowalczyk|Kamińska|Lewandowska|Zielińska|Szymańska|Woźniak|Dąbrowska|Kozłowska|Jankowska|Mazur|Kwiatkowska|Krawczyk|Piotrowska|Grabowska|Nowakowska|Pawłowska" },
    cz: { m: "Jakub|Jan|Tomáš|Lukáš|Matěj|Ondřej|Petr|Vojtěch|David|Filip", f: "Tereza|Eliška|Anna|Kateřina|Lucie|Veronika|Barbora|Markéta|Klára|Petra",
      last: "Novák|Svoboda|Novotný|Dvořák|Černý|Procházka|Kučera|Veselý|Horák|Němec|Pokorný|Marek|Pospíšil|Hájek|Jelínek|Král|Růžička|Beneš|Fiala|Sedláček",
      lastF: "Nováková|Svobodová|Novotná|Dvořáková|Černá|Procházková|Kučerová|Veselá|Horáková|Němcová|Pokorná|Marková|Pospíšilová|Hájková|Jelínková|Králová|Růžičková|Benešová|Fialová|Sedláčková" },
    hu: { order: "lf", m: "Bence|Máté|Levente|Dávid|Balázs|Gergő|Ádám|Zoltán|Péter|Tamás", f: "Anna|Hanna|Zsófia|Réka|Eszter|Dóra|Viktória|Katalin|Fanni|Noémi",
      last: "Nagy|Kovács|Tóth|Szabó|Horváth|Varga|Kiss|Molnár|Németh|Farkas|Balogh|Papp|Takács|Juhász|Lakatos|Mészáros|Oláh|Simon|Rácz|Fekete" },
    ro: { m: "Andrei|Alexandru|Ionuț|Mihai|Florin|Cristian|Bogdan|Răzvan|Vlad|Adrian", f: "Ioana|Maria|Elena|Andreea|Alexandra|Cristina|Mihaela|Bianca|Raluca|Diana",
      last: "Popescu|Ionescu|Popa|Constantin|Stan|Dumitru|Stoica|Gheorghe|Matei|Ciobanu|Rusu|Munteanu|Marin|Tudor|Florea|Dobre|Barbu|Nistor|Moldovan|Lungu" },
    se: { m: "Erik|Lars|Johan|Oskar|Anders|Karl|Nils|Gustav|Axel|Viktor", f: "Anna|Emma|Maja|Elin|Sara|Ingrid|Linnea|Frida|Karin|Ebba",
      last: "Andersson|Johansson|Karlsson|Nilsson|Eriksson|Larsson|Olsson|Persson|Svensson|Gustafsson|Pettersson|Jonsson|Lindberg|Lindström|Lindqvist|Berg|Bergström|Lundgren|Holm|Sandberg" },
    no: { m: "Ole|Magnus|Henrik|Sindre|Eirik|Håkon|Jonas|Sander|Kristian|Torbjørn", f: "Ingrid|Nora|Sigrid|Kari|Ida|Silje|Marit|Hanne|Ane|Thea",
      last: "Hansen|Johansen|Olsen|Larsen|Andersen|Pedersen|Nilsen|Kristiansen|Jensen|Karlsen|Johnsen|Pettersen|Eriksen|Berg|Haugen|Hagen|Bakken|Dahl|Solberg|Lie" },
    dk: { m: "Mads|Rasmus|Mikkel|Søren|Anders|Frederik|Jonas|Kasper|Niels|Emil", f: "Mette|Sofie|Freja|Ida|Camilla|Line|Mathilde|Signe|Anne|Louise",
      last: "Jensen|Nielsen|Hansen|Pedersen|Andersen|Christensen|Larsen|Sørensen|Rasmussen|Jørgensen|Petersen|Madsen|Kristensen|Olsen|Thomsen|Poulsen|Johansen|Møller|Mortensen|Knudsen" },
    fi: { m: "Mikko|Juha|Antti|Ville|Jussi|Teemu|Lauri|Eetu|Aleksi|Janne", f: "Aino|Emilia|Laura|Johanna|Sanna|Elina|Minna|Kaisa|Veera|Noora",
      last: "Korhonen|Virtanen|Mäkinen|Nieminen|Mäkelä|Hämäläinen|Laine|Heikkinen|Koskinen|Järvinen|Lehtonen|Lehtinen|Saarinen|Salminen|Heinonen|Niemi|Heikkilä|Kinnunen|Salonen|Turunen" },
    ru: { m: "Aleksandr|Dmitry|Sergey|Andrey|Alexey|Maxim|Ivan|Nikolai|Pavel|Mikhail", f: "Anastasia|Maria|Ekaterina|Olga|Tatiana|Natalia|Yulia|Elena|Darya|Irina",
      last: "Ivanov|Smirnov|Kuznetsov|Popov|Vasiliev|Petrov|Sokolov|Mikhailov|Novikov|Fedorov|Morozov|Volkov|Alekseev|Lebedev|Semenov|Egorov|Pavlov|Kozlov|Stepanov|Nikolaev",
      lastF: "Ivanova|Smirnova|Kuznetsova|Popova|Vasilieva|Petrova|Sokolova|Mikhailova|Novikova|Fedorova|Morozova|Volkova|Alekseeva|Lebedeva|Semenova|Egorova|Pavlova|Kozlova|Stepanova|Nikolaeva" },
    ua: { m: "Oleksandr|Andriy|Dmytro|Serhiy|Taras|Bohdan|Mykola|Yuriy|Volodymyr|Ivan", f: "Olena|Iryna|Oksana|Natalia|Yulia|Kateryna|Sofiia|Anastasiia|Tetiana|Daryna",
      last: "Melnyk|Shevchenko|Boyko|Kovalenko|Bondarenko|Tkachenko|Kovalchuk|Kravchenko|Oliynyk|Shevchuk|Polishchuk|Lysenko|Savchenko|Rudenko|Moroz|Marchenko|Petrenko|Kravets|Pavlenko|Klymenko" },
    tr: { m: "Mehmet|Mustafa|Ahmet|Emre|Burak|Can|Murat|Kerem|Oğuz|Serkan", f: "Ayşe|Elif|Zeynep|Fatma|Merve|Selin|Ece|Büşra|Defne|Gizem",
      last: "Yılmaz|Kaya|Demir|Şahin|Çelik|Yıldız|Yıldırım|Öztürk|Aydın|Özdemir|Arslan|Doğan|Kılıç|Aslan|Çetin|Kara|Koç|Kurt|Özkan|Şimşek" },
    mx: { m: "José Luis|Juan Carlos|Miguel Ángel|Alejandro|Diego|Fernando|Ricardo|Eduardo|Arturo|Javier", f: "Guadalupe|María José|Fernanda|Ximena|Daniela|Valeria|Mariana|Alejandra|Gabriela|Andrea",
      last: "Hernández|García|Martínez|López|González|Pérez|Rodríguez|Sánchez|Ramírez|Cruz|Flores|Gómez|Morales|Vázquez|Reyes|Jiménez|Torres|Díaz|Gutiérrez|Ruiz" },
    br: { m: "Lucas|Gabriel|Matheus|Rafael|Guilherme|Felipe|Thiago|Rodrigo|Bruno|Leandro", f: "Ana Clara|Juliana|Larissa|Camila|Fernanda|Beatriz|Letícia|Mariana|Gabriela|Bianca",
      last: "Silva|Santos|Oliveira|Souza|Rodrigues|Ferreira|Alves|Pereira|Lima|Gomes|Costa|Ribeiro|Martins|Carvalho|Almeida|Lopes|Soares|Fernandes|Vieira|Barbosa" },
    ar: { m: "Matías|Santiago|Facundo|Nicolás|Agustín|Lautaro|Gonzalo|Federico|Tomás|Ezequiel", f: "Sofía|Valentina|Camila|Lucía|Florencia|Agustina|Micaela|Martina|Julieta|Rocío",
      last: "González|Rodríguez|Gómez|Fernández|López|Díaz|Martínez|Pérez|García|Sánchez|Romero|Sosa|Álvarez|Torres|Ruiz|Ramírez|Flores|Benítez|Acosta|Medina" },
    co: { m: "Juan David|Andrés|Santiago|Sebastián|Camilo|Felipe|Julián|Mateo|Alejandro|Esteban", f: "Valentina|Daniela|Laura|Natalia|Paula|Juliana|Manuela|Catalina|Isabella|Mariana",
      last: "Rodríguez|Gómez|González|Martínez|García|López|Hernández|Sánchez|Ramírez|Pérez|Díaz|Muñoz|Rojas|Moreno|Jiménez|Vargas|Castro|Ortiz|Restrepo|Osorio" },
    cl: { m: "Benjamín|Vicente|Matías|Cristóbal|Felipe|Diego|Ignacio|Sebastián|Joaquín|Rodrigo", f: "Javiera|Catalina|Constanza|Francisca|Antonia|Valentina|Fernanda|Josefa|Camila|Trinidad",
      last: "González|Muñoz|Rojas|Díaz|Pérez|Soto|Contreras|Silva|Martínez|Sepúlveda|Morales|Rodríguez|López|Fuentes|Hernández|Torres|Araya|Flores|Espinoza|Valenzuela" },
    // (the other Spanish-speaking countries of the Americas)
    latam: { m: "Luis|Carlos|José|Jorge|Óscar|Manuel|Víctor|Raúl|Héctor|Ernesto", f: "María|Rosa|Ana|Carmen|Gabriela|Patricia|Lucía|Sofía|Paola|Claudia",
      last: "Rodríguez|Pérez|González|Hernández|García|López|Martínez|Ramírez|Torres|Flores|Vargas|Castillo|Mendoza|Rojas|Morales|Ortega|Chávez|Ramos|Guzmán|Medina" },
    ph: { m: "Mark Anthony|John Paul|Jericho|Paolo|Carlo|Ramon|Joel|Angelo|Christian|Rodel", f: "Maria Clara|Kristine|Jessa|Angelica|Joanna|Princess|Mariel|Camille|Rowena|Lovely",
      last: "Santos|Cruz|Bautista|Ocampo|Garcia|Mendoza|Torres|Tomas|Andrada|Castillo|Flores|Villanueva|Ramos|Castro|Rivera|Aquino|Navarro|Salazar|Mercado|Dela Cruz" },
    tw: { order: "lf", m: "Wei-Lun|Chih-Hao|Yu-Cheng|Chia-Hao|Po-Han|Tzu-Wei|Chun-Chieh|Kuan-Ting|Cheng-Han|Yen-Ting", f: "Yi-Ting|Shu-Fen|Hsin-Yi|Ya-Ting|Pei-Shan|Yu-Chen|Mei-Ling|Hui-Chun|Chia-Ying|Wan-Ting",
      last: "Chen|Lin|Huang|Chang|Li|Wang|Wu|Liu|Tsai|Yang|Hsu|Cheng|Hsieh|Hung|Kuo|Chiu|Tseng|Liao|Lai|Chou" },
    // (Hong Kong: an English first name and a Cantonese family name, as the city says them)
    hk: { m: "Kelvin|Ivan|Jason|Wilson|Raymond|Calvin|Edmund|Terence|Alvin|Matthew", f: "Cheryl|Joyce|Winnie|Mandy|Karen|Vivian|Florence|Natalie|Gigi|Cherry",
      last: "Chan|Wong|Lee|Cheung|Lau|Ng|Leung|Ho|Cheng|Lam|Yeung|Tsang|Chow|Fung|Tang|Kwok|Tse|Mak|Choi|Yip" },
    cn: { order: "lf", m: "Wei|Hao|Jie|Lei|Tao|Zhiwei|Peng|Jun|Ming|Qiang", f: "Fang|Jing|Xiaoyan|Min|Yan|Ting|Lili|Xue|Yue|Hui",
      last: "Wang|Li|Zhang|Liu|Chen|Yang|Huang|Zhao|Wu|Zhou|Xu|Sun|Ma|Zhu|Hu|Guo|He|Gao|Lin|Luo" },
    jp: { m: "Haruto|Yuto|Sota|Ren|Daiki|Takumi|Kenta|Shota|Ryo|Kaito", f: "Yui|Hina|Sakura|Aoi|Misaki|Yuna|Nanami|Haruka|Riko|Mei",
      last: "Sato|Suzuki|Takahashi|Tanaka|Watanabe|Ito|Yamamoto|Nakamura|Kobayashi|Kato|Yoshida|Yamada|Sasaki|Yamaguchi|Matsumoto|Inoue|Kimura|Hayashi|Shimizu|Mori" },
    kr: { order: "lf", m: "Min-jun|Seo-jun|Ji-ho|Hyun-woo|Dong-hyun|Jun-young|Sung-min|Jae-won|Tae-yang|Woo-jin", f: "Ji-woo|Seo-yeon|Min-seo|Ha-eun|Ji-min|Su-bin|Ye-jin|Eun-ji|Da-eun|Hye-jin",
      last: "Kim|Lee|Park|Choi|Jung|Kang|Cho|Yoon|Jang|Lim|Han|Oh|Seo|Shin|Kwon|Hwang|Ahn|Song|Yoo|Hong" },
    vn: { order: "lf", m: "Văn Hùng|Minh Tuấn|Quốc Bảo|Đức Anh|Hoàng Nam|Thanh Tùng|Văn Long|Minh Khôi|Gia Huy|Tiến Dũng", f: "Thu Hà|Minh Anh|Ngọc Lan|Thanh Hương|Phương Linh|Bảo Ngọc|Thảo Vy|Mai Anh|Khánh Linh|Thu Trang",
      last: "Nguyễn|Trần|Lê|Phạm|Hoàng|Huỳnh|Phan|Vũ|Võ|Đặng|Bùi|Đỗ|Hồ|Ngô|Dương|Lý|Đào|Đinh|Mai|Trịnh" },
    th: { m: "Somchai|Anan|Chaiwat|Kittisak|Nattapong|Prasert|Sompong|Thanakorn|Wichai|Jirayu", f: "Siriporn|Nattaya|Kanokwan|Pimchanok|Ratchanee|Suda|Wanida|Achara|Malee|Porntip",
      last: "Saetang|Wongsawat|Srisuk|Rattanakorn|Thongchai|Boonmee|Sukjai|Kaewmanee|Suwannarat|Jaidee|Phromma|Sombat|Chanthara|Inthapan|Wongsuwan|Kongkaew|Sangthong|Buasri|Panyawong|Charoenrat" },
    id: { m: "Budi|Agus|Rizky|Dedi|Andi|Fajar|Hendra|Yoga|Bayu|Arif", f: "Siti|Dewi|Ayu|Putri|Rina|Indah|Sri|Nur|Fitri|Wulan",
      last: "Santoso|Wijaya|Saputra|Hidayat|Kusuma|Pratama|Setiawan|Gunawan|Nugroho|Susanto|Rahayu|Wibowo|Lestari|Hartono|Kurniawan|Purnomo|Halim|Sutanto|Firmansyah|Utomo" },
    // (Malaysia: a Malay name and a father's name after it)
    my: { m: "Ahmad|Muhammad Hafiz|Amir|Izzat|Aiman|Syafiq|Faizal|Haziq|Danial|Hakim", f: "Nur Aisyah|Siti Aminah|Nurul Huda|Farah|Aina|Syafiqah|Liyana|Amira|Hani|Balqis",
      last: "Ismail|Rahman|Hassan|Abdullah|Yusof|Ibrahim|Osman|Hamid|Aziz|Razak|Salleh|Omar|Rashid|Kassim|Jaafar|Latif|Mahmud|Sulaiman|Zakaria|Mohamad" },
    sg: { order: "lf", m: "Wei Ming|Jun Jie|Zhi Hao|Kai Wen|Jia Wei|Wei Jie|Yong Sheng|Jian Hong|Guo Liang|Zhen Yu", f: "Xin Yi|Hui Min|Jia Hui|Li Ting|Shu Ting|Pei Shan|Wen Qi|Yi Ling|Mei Ling|Hui Wen",
      last: "Tan|Lim|Lee|Ng|Ong|Wong|Goh|Chua|Chan|Koh|Teo|Ang|Yeo|Tay|Ho|Low|Toh|Sim|Chong|Chia" },
    in: { m: "Aarav|Rohan|Arjun|Vikram|Rahul|Karan|Siddharth|Aditya|Pranav|Nikhil", f: "Priya|Ananya|Kavya|Diya|Sneha|Pooja|Ishita|Neha|Meera|Aditi",
      last: "Sharma|Patel|Singh|Kumar|Gupta|Reddy|Iyer|Nair|Desai|Mehta|Joshi|Rao|Verma|Shah|Chopra|Malhotra|Banerjee|Menon|Pillai|Kapoor" },
    pk: { m: "Ali|Ahmed|Bilal|Hamza|Usman|Faisal|Zain|Asad|Saad|Kamran", f: "Ayesha|Fatima|Sana|Hira|Mahnoor|Zainab|Amna|Mehwish|Sadia|Iqra",
      last: "Khan|Malik|Hussain|Qureshi|Butt|Chaudhry|Sheikh|Raza|Iqbal|Abbasi|Mirza|Siddiqui|Shah|Javed|Akhtar|Rana|Bhatti|Awan|Mughal|Baig" },
    // (the Gulf: the Emirates, Saudi Arabia, Qatar, Kuwait, Bahrain, Oman)
    gulf: { m: "Mohammed|Abdullah|Khalid|Saeed|Rashid|Sultan|Hamad|Faisal|Omar|Yousef", f: "Fatima|Mariam|Noura|Aisha|Hessa|Shamma|Reem|Latifa|Maitha|Sara",
      last: "Al Mansouri|Al Hashemi|Al Nuaimi|Al Mazrouei|Al Shamsi|Al Dhaheri|Al Ketbi|Al Suwaidi|Al Marri|Al Zaabi|Al Otaibi|Al Ghamdi|Al Harbi|Al Qahtani|Al Dosari|Al Shehri|Al Mutairi|Al Kuwari|Al Sulaiti|Al Balushi" },
    eg: { m: "Ahmed|Mohamed|Mostafa|Omar|Karim|Youssef|Tarek|Amr|Hossam|Sherif", f: "Mona|Nour|Yasmin|Salma|Heba|Dina|Rania|Mariam|Aya|Hala",
      last: "Hassan|Ibrahim|Mahmoud|Abdel Rahman|Saeed|Farouk|Mansour|Fathy|Ezzat|Shaker|El Sayed|Gamal|Ragab|Soliman|Salem|Badawi|Fawzy|Hegazy|Zaki|Naguib" },
    // (the Maghreb: Morocco, Algeria, Tunisia)
    ma: { m: "Youssef|Mehdi|Hamza|Amine|Anas|Ayoub|Omar|Karim|Soufiane|Reda", f: "Fatima Zahra|Salma|Imane|Khadija|Meryem|Sanaa|Hajar|Nadia|Ghita|Kawtar",
      last: "El Amrani|Benali|Alaoui|Bennani|Tazi|El Idrissi|Berrada|Chraibi|Ouazzani|El Fassi|Lahlou|Benjelloun|Squalli|Kettani|Bouzid|Haddad|Ziani|Mansouri|Cherkaoui|Naciri" },
    // (the Levant: Lebanon, Jordan, Syria, Palestine)
    levant: { m: "Rami|Karim|Elie|Fadi|Ziad|Nabil|Samir|Tarek|Georges|Walid", f: "Lina|Rana|Maya|Nour|Dana|Rita|Hiba|Joelle|Lara|Yara",
      last: "Haddad|Khoury|Nassar|Saad|Aoun|Hajj|Sleiman|Abboud|Karam|Hanna|Mansour|Daher|Azar|Sabbagh|Tannous|Asmar|Shami|Masri|Najjar|Haddadin" },
    il: { m: "Noam|Itai|Yonatan|Omer|Eitan|Ariel|Daniel|Amit|Yuval|Guy", f: "Noa|Maya|Tamar|Shira|Yael|Michal|Adi|Roni|Talia|Hila",
      last: "Cohen|Levi|Mizrahi|Peretz|Biton|Dahan|Avraham|Friedman|Azulai|Malka|Katz|Shapiro|Ben David|Amar|Segal|Golan|Ohana|Shalom|Gabay|Rosen" },
    ir: { m: "Reza|Ali|Mohammad|Amir|Hossein|Mehdi|Saeed|Arash|Kian|Babak", f: "Sara|Maryam|Fatemeh|Zahra|Niloofar|Shirin|Parisa|Leila|Mahsa|Yasaman",
      last: "Ahmadi|Hosseini|Mohammadi|Rezaei|Moradi|Karimi|Jafari|Rahimi|Hashemi|Ghasemi|Sadeghi|Mousavi|Kazemi|Ebrahimi|Rostami|Shirazi|Tehrani|Nouri|Amini|Bagheri" },
    ng: { m: "Chinedu|Emeka|Tunde|Femi|Ibrahim|Chukwuemeka|Olumide|Segun|Musa|Obinna", f: "Ngozi|Chioma|Adaeze|Funmilayo|Aisha|Folake|Amaka|Temitope|Zainab|Ifeoma",
      last: "Okafor|Adeyemi|Okonkwo|Balogun|Eze|Abubakar|Nwosu|Adebayo|Ogunleye|Bello|Okeke|Olawale|Chukwu|Adeleke|Danjuma|Obi|Akande|Nnamdi|Lawal|Oyelaran" },
    ke: { m: "Brian|Kevin|Dennis|Collins|Victor|Felix|Eric|Samuel|Joseph|Daniel", f: "Faith|Mercy|Grace|Joy|Esther|Purity|Winnie|Caroline|Lucy|Ann",
      last: "Otieno|Wanjiru|Kamau|Mwangi|Ochieng|Njoroge|Kiprop|Mutua|Wambui|Onyango|Kariuki|Chebet|Kipkemboi|Achieng|Wekesa|Odhiambo|Njeri|Maina|Kiplagat|Barasa" }
  };

  // (a country, ISO 3166 in lower case, -> its pool - ca, be and ch by the language: countryOf)
  var COUNTRY_POOL = {
    us: "us", gb: "gb", ie: "ie", au: "au", nz: "nz", za: "za", fr: "fr", lu: "fr", mc: "fr", nl: "nl", de: "de", at: "at", li: "ch",
    es: "es", pt: "pt", it: "it", sm: "it", va: "it", gr: "gr", cy: "gr", pl: "pl", cz: "cz", sk: "cz", hu: "hu", ro: "ro", md: "ro",
    se: "se", no: "no", dk: "dk", fi: "fi", ru: "ru", ua: "ua", tr: "tr", mx: "mx", br: "br", ar: "ar", co: "co", cl: "cl",
    pe: "latam", ve: "latam", ec: "latam", bo: "latam", py: "latam", uy: "latam", cr: "latam", pa: "latam", gt: "latam", hn: "latam",
    sv: "latam", ni: "latam", do: "latam", cu: "latam", pr: "latam", ph: "ph", tw: "tw", hk: "hk", mo: "hk", cn: "cn", jp: "jp",
    kr: "kr", vn: "vn", th: "th", id: "id", my: "my", sg: "sg", in: "in", pk: "pk", ae: "gulf", sa: "gulf", qa: "gulf", kw: "gulf",
    bh: "gulf", om: "gulf", eg: "eg", ma: "ma", dz: "ma", tn: "ma", lb: "levant", jo: "levant", sy: "levant", ps: "levant", il: "il",
    ir: "ir", ng: "ng", ke: "ke"
  };
  // (a time zone -> its country: each zone named once in the country's list; some by their start - every zone
  // under America/Indiana/ is the United States')
  var ZONE_LISTS = {
    us: "America/New_York America/Chicago America/Denver America/Los_Angeles America/Phoenix America/Anchorage America/Juneau America/Sitka America/Nome America/Yakutat America/Metlakatla America/Adak Pacific/Honolulu America/Detroit America/Boise America/Menominee US/Eastern US/Central US/Mountain US/Pacific US/Alaska US/Hawaii US/Arizona",
    ca: "America/Toronto America/Montreal America/Vancouver America/Edmonton America/Winnipeg America/Halifax America/St_Johns America/Regina America/Moncton America/Whitehorse America/Yellowknife America/Iqaluit America/Thunder_Bay America/Nipigon America/Rainy_River America/Glace_Bay America/Goose_Bay America/Dawson_Creek America/Fort_Nelson America/Creston America/Swift_Current America/Cambridge_Bay America/Rankin_Inlet America/Resolute America/Inuvik America/Dawson America/Atikokan America/Blanc-Sablon America/Pangnirtung",
    mx: "America/Mexico_City America/Cancun America/Merida America/Monterrey America/Matamoros America/Chihuahua America/Ojinaga America/Mazatlan America/Bahia_Banderas America/Hermosillo America/Tijuana America/Ciudad_Juarez",
    br: "America/Sao_Paulo America/Rio_Branco America/Manaus America/Belem America/Fortaleza America/Recife America/Bahia America/Maceio America/Cuiaba America/Campo_Grande America/Porto_Velho America/Boa_Vista America/Araguaina America/Santarem America/Noronha America/Eirunepe",
    ar: "America/Buenos_Aires America/Cordoba", co: "America/Bogota", cl: "America/Santiago America/Punta_Arenas Pacific/Easter", pe: "America/Lima",
    ve: "America/Caracas", ec: "America/Guayaquil", bo: "America/La_Paz", py: "America/Asuncion", uy: "America/Montevideo", cr: "America/Costa_Rica",
    pa: "America/Panama", gt: "America/Guatemala", hn: "America/Tegucigalpa", sv: "America/El_Salvador", ni: "America/Managua",
    do: "America/Santo_Domingo", cu: "America/Havana", pr: "America/Puerto_Rico",
    gb: "Europe/London Europe/Belfast Europe/Jersey Europe/Guernsey Europe/Isle_of_Man", ie: "Europe/Dublin", fr: "Europe/Paris", mc: "Europe/Monaco",
    lu: "Europe/Luxembourg", be: "Europe/Brussels", nl: "Europe/Amsterdam", de: "Europe/Berlin Europe/Busingen", at: "Europe/Vienna",
    ch: "Europe/Zurich", li: "Europe/Vaduz", es: "Europe/Madrid Atlantic/Canary Africa/Ceuta", pt: "Europe/Lisbon Atlantic/Madeira Atlantic/Azores",
    it: "Europe/Rome", sm: "Europe/San_Marino", va: "Europe/Vatican", gr: "Europe/Athens", cy: "Asia/Nicosia Europe/Nicosia Asia/Famagusta",
    pl: "Europe/Warsaw", cz: "Europe/Prague", sk: "Europe/Bratislava", hu: "Europe/Budapest", ro: "Europe/Bucharest", md: "Europe/Chisinau",
    se: "Europe/Stockholm", no: "Europe/Oslo", dk: "Europe/Copenhagen", fi: "Europe/Helsinki",
    ru: "Europe/Moscow Europe/Kaliningrad Europe/Samara Europe/Volgograd Europe/Kirov Europe/Astrakhan Europe/Saratov Europe/Ulyanovsk Asia/Yekaterinburg Asia/Omsk Asia/Novosibirsk Asia/Barnaul Asia/Tomsk Asia/Novokuznetsk Asia/Krasnoyarsk Asia/Irkutsk Asia/Chita Asia/Yakutsk Asia/Khandyga Asia/Vladivostok Asia/Ust-Nera Asia/Magadan Asia/Sakhalin Asia/Srednekolymsk Asia/Kamchatka Asia/Anadyr",
    ua: "Europe/Kyiv Europe/Kiev Europe/Uzhgorod Europe/Zaporozhye", tr: "Europe/Istanbul Asia/Istanbul",
    ph: "Asia/Manila", tw: "Asia/Taipei", hk: "Asia/Hong_Kong", mo: "Asia/Macau", cn: "Asia/Shanghai Asia/Urumqi Asia/Chongqing Asia/Harbin PRC",
    jp: "Asia/Tokyo", kr: "Asia/Seoul", vn: "Asia/Ho_Chi_Minh Asia/Saigon", th: "Asia/Bangkok", id: "Asia/Jakarta Asia/Makassar Asia/Jayapura Asia/Pontianak",
    my: "Asia/Kuala_Lumpur Asia/Kuching", sg: "Asia/Singapore", in: "Asia/Kolkata Asia/Calcutta", pk: "Asia/Karachi", ae: "Asia/Dubai",
    sa: "Asia/Riyadh", qa: "Asia/Qatar", kw: "Asia/Kuwait", bh: "Asia/Bahrain", om: "Asia/Muscat", il: "Asia/Jerusalem Asia/Tel_Aviv",
    lb: "Asia/Beirut", jo: "Asia/Amman", sy: "Asia/Damascus", ps: "Asia/Gaza Asia/Hebron", ir: "Asia/Tehran",
    za: "Africa/Johannesburg", ng: "Africa/Lagos", eg: "Africa/Cairo", ma: "Africa/Casablanca Africa/El_Aaiun", dz: "Africa/Algiers", tn: "Africa/Tunis",
    ke: "Africa/Nairobi", nz: "Pacific/Auckland Pacific/Chatham"
  };
  var ZONE_STARTS = [["America/Indiana/", "us"], ["America/Kentucky/", "us"], ["America/North_Dakota/", "us"], ["America/Argentina/", "ar"], ["Australia/", "au"]];
  var ZONES = {};
  Object.keys(ZONE_LISTS).forEach(function (cc) { ZONE_LISTS[cc].split(" ").forEach(function (z) { ZONES[z] = cc; }); });
  // (a language alone - no region with it - -> a pool)
  var LANGUAGE_POOL = {
    en: "us", fr: "fr", es: "es", de: "de", it: "it", pt: "pt", nl: "nl", sv: "se", nb: "no", nn: "no", no: "no", da: "dk", fi: "fi",
    pl: "pl", cs: "cz", sk: "cz", hu: "hu", ro: "ro", el: "gr", ru: "ru", uk: "ua", tr: "tr", ja: "jp", ko: "kr", zh: "cn", yue: "hk",
    vi: "vn", th: "th", id: "id", ms: "my", hi: "in", ur: "pk", ar: "eg", he: "il", fa: "ir", tl: "ph", fil: "ph"
  };

  var parsed = {};
  function pool(key) {
    if (!parsed[key]) {
      var P = POOLS[key], split = function (s) { return s ? s.split("|") : null; };
      parsed[key] = { m: split(P.m), f: split(P.f), last: split(P.last), lastF: split(P.lastF), order: P.order || "fl" };
    }
    return parsed[key];
  }

  // (the device's: its time zone, its languages - each one the caller may give instead)
  function deviceZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { return ""; } }
  function deviceLanguages() {
    try { return (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]).filter(Boolean); } catch (e) { return []; }
  }
  function countryOfZone(z) {
    if (!z) return "";
    if (ZONES[z]) return ZONES[z];
    for (var i = 0; i < ZONE_STARTS.length; i++) if (z.indexOf(ZONE_STARTS[i][0]) === 0) return ZONE_STARTS[i][1];
    return "";
  }
  // (a country -> its pool, the language deciding where the country has two or three)
  function poolOfCountry(cc, lang) {
    if (cc === "ca") return /^fr/.test(lang) ? "ca_fr" : "ca_en";
    if (cc === "be") return /^fr/.test(lang) ? "be_fr" : "be_nl";
    if (cc === "ch") return /^fr/.test(lang) ? "fr" : /^it/.test(lang) ? "it" : "ch";
    return COUNTRY_POOL[cc] || "";
  }
  // opts: { timeZone, languages (the browser's, its own order), appLanguage (the app's: "english", "french",
  // "spanish", "tagalog", "cantonese") }
  function countryOf(opts) {
    opts = opts || {};
    var zone = opts.timeZone !== undefined ? opts.timeZone : deviceZone();
    var langs = (opts.languages !== undefined ? opts.languages : deviceLanguages()).map(function (l) { return String(l).toLowerCase(); });
    var app = String(opts.appLanguage || "").toLowerCase();
    // (the app in the players' own language: their names, wherever the table is)
    if (app === "tagalog") return "ph";
    if (app === "cantonese") return "hk";
    // (French or not, for Canada, Belgium and Switzerland: the app's language when it's French, else the browser's)
    var lang = app === "french" ? "fr" : (langs[0] || "");
    var key = poolOfCountry(countryOfZone(zone), lang);
    if (key) return key;
    for (var i = 0; i < langs.length; i++) {
      // ("zh-Hant-TW": the region after the script)
      var region = (/^[a-z]{2,3}(?:[-_][a-z]{4})?[-_]([a-z]{2})(?:[-_]|$)/.exec(langs[i]) || [])[1];
      key = region ? poolOfCountry(region, langs[i]) : "";
      if (key) return key;
    }
    for (i = 0; i < langs.length; i++) {
      key = LANGUAGE_POOL[langs[i].split(/[-_]/)[0]];
      if (key) return key;
    }
    return "us";
  }

  // (a name's words, as compared: lower case, no accents - "Jean-François" is jean, francois)
  function fold(s) {
    s = String(s || "").toLowerCase();
    try { s = s.normalize("NFD").replace(/[̀-ͯ]/g, ""); } catch (e) {}
    return s;
  }
  function wordsOf(s) { return fold(s).split(/[\s\-'’.,]+/).filter(Boolean); }
  function clashes(name, names) {
    var mine = wordsOf(name), theirs = {};
    (names || []).forEach(function (n) { wordsOf(n).forEach(function (w) { theirs[w] = true; }); });
    return mine.some(function (w) { return theirs[w]; });
  }
  function cryptoRnd() {
    try { var a = new Uint32Array(1); root.crypto.getRandomValues(a); return a[0] / 4294967296; } catch (e) { return Math.random(); }
  }

  // opts: { pool (left out: this device's, with appLanguage - countryOf), taken (the names given already), avoid (the
  // names known), rnd }
  function pick(opts) {
    opts = opts || {};
    var key = opts.pool && POOLS[opts.pool] ? opts.pool : countryOf({ appLanguage: opts.appLanguage });
    var P = pool(key), rnd = typeof opts.rnd === "function" ? opts.rnd : cryptoRnd;
    var avoid = {}, taken = {};
    (opts.avoid || []).forEach(function (n) { wordsOf(n).forEach(function (w) { avoid[w] = true; }); });
    (opts.taken || []).forEach(function (n) { taken[fold(n)] = true; });
    var compose = function (g, i, j) {
      var first = P[g][i], last = g === "f" && P.lastF ? P.lastF[j] : P.last[j];
      return P.order === "lf" ? last + " " + first : first + " " + last;
    };
    var allowed = function (g, i, j) {
      var first = P[g][i], last = g === "f" && P.lastF ? P.lastF[j] : P.last[j], fw = wordsOf(first), lw = wordsOf(last);
      return !fw.concat(lw).some(function (w) { return avoid[w]; }) && !fw.some(function (w) { return lw.indexOf(w) !== -1; });
    };
    // (by chance first - a name nobody here has and no word of one known)
    for (var t = 0; t < 80; t++) {
      var g = rnd() < 0.5 ? "m" : "f", i = Math.floor(rnd() * P[g].length), j = Math.floor(rnd() * P.last.length);
      if (allowed(g, i, j) && !taken[fold(compose(g, i, j))]) return compose(g, i, j);
    }
    // (then every one, from a place by chance; every one given already: the first allowed, with a number)
    var all = [];
    ["m", "f"].forEach(function (g) { for (var i = 0; i < P[g].length; i++) for (var j = 0; j < P.last.length; j++) if (allowed(g, i, j)) all.push(compose(g, i, j)); });
    if (!all.length) return key === "us" ? "" : pick({ pool: "us", taken: opts.taken, avoid: opts.avoid, rnd: rnd });
    var from = Math.floor(rnd() * all.length);
    for (var k = 0; k < all.length; k++) { var n = all[(from + k) % all.length]; if (!taken[fold(n)]) return n; }
    for (var num = 2; num < 100000; num++) { var numbered = all[from] + " " + num; if (!taken[fold(numbered)]) return numbered; }
    return "";
  }

  var api = { POOLS: POOLS, countryOf: countryOf, pick: pick, clashes: clashes };
  root.PMCFakeNames = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
