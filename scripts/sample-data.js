// Invented records for local development. Nothing here comes from the live app.
const DAY = 24 * 60 * 60 * 1000;

function build({ newId, passkeyHash }) {
  const now = Date.now();
  const iso = (daysAgo = 0) => new Date(now - daysAgo * DAY).toISOString();
  const dateOnly = (daysFromNow = 0) => {
    const d = new Date(now + daysFromNow * DAY);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  };

  const sectionTitles = {
    default: "Notes",
    ideas: "Ideas",
    reading: "Reading",
    recipes: "Recipes",
    "side-projects": "Side projects",
    archive: "Archive",
  };

  const noteRows = [
    ["default", "Dec 26, 2026, 8:12 AM", "Call the internet provider about the slow upload speed.\n\n- account number is on the last bill\n- ask for a line test, not another router reboot"],
    ["default", "Packing list", "- [x] Charger and power bank\n- [x] Passport\n- [ ] Rain jacket\n- [ ] Earplugs\n- [ ] Book for the ferry"],
    ["default", "Wi-Fi at the studio", "Network is on the whiteboard near the door. The **5 GHz** one drops behind the kitchen wall."],
    ["default", "A long title that keeps going so the layout has to decide whether to wrap it or cut it off at the edge", "Short body."],
    ["default", "Gift ideas", "1. Film for the old camera\n2. Good olive oil\n3. That enamel mug, the *blue* one"],
    ["default", "Meeting leftovers", "> Nobody owns the release checklist.\n\nWrite it down once, link it everywhere. See [the draft](https://example.com/checklist)."],
    ["ideas", "Widget that shows only today", "One line per thing. No counts, no streaks.\n\nIf it is empty, say so and stop."],
    ["ideas", "Name candidates", "`tiny-ledger`, `plain-log`, `after-lunch`"],
    ["ideas", "Batch the boring parts", "Every Friday:\n\n1. Rename the screenshots\n2. Empty the inbox folder\n3. Close the tabs that have been open since Monday"],
    ["reading", "Notes on typography", "## Line length\n\n45 to 75 characters. On a phone that means the margins matter more than the font size.\n\n## Rhythm\n\nPick one spacing unit and stay with it."],
    ["reading", "Quote to keep", "> Simplicity is not the absence of clutter; it is what is left when the point is clear."],
    ["recipes", "Garlic rice", "| Item | Amount |\n| --- | --- |\n| Day-old rice | 3 cups |\n| Garlic | 6 cloves |\n| Oil | 2 tbsp |\n\nFry the garlic slowly. Take it out before it goes brown, add it back at the end."],
    ["recipes", "Cold brew", "100 g coarse grounds, 1 L water, 14 hours in the fridge. Filter twice."],
    ["side-projects", "Backup script", "Keep three copies.\n\n```bash\nrsync -a --delete ~/work/ /mnt/backup/work/\nfind /mnt/backup -name '*.tmp' -mtime +7 -print\n```\n\nCheck the exit code before deleting anything."],
    ["side-projects", "Keyboard layout", "- Layer 1: symbols under the home row\n- Layer 2: arrows on `hjkl`\n- Leave the thumb keys alone"],
    ["side-projects", "Port map", "| Service | Port |\n| --- | --- |\n| web | 8080 |\n| api | 8081 |\n| metrics | 9100 |"],
    ["archive", "Old desk measurements", "140 x 70 cm, 73 cm high. The new one should be 5 cm lower."],
  ];
  const orderBySection = {};
  const notes = noteRows.map(([sectionId, title, body], i) => {
    const order = orderBySection[sectionId] ?? 0;
    orderBySection[sectionId] = order + 1;
    return { id: newId(), title, body, sectionId, order, createdAt: iso(i) };
  });

  const sections = Object.entries(sectionTitles).map(([id, title], order) => ({
    id,
    title,
    order,
    createdAt: iso(90),
    noteCount: orderBySection[id] ?? 0,
  }));

  const edenEntries = [
    [0, "- Moved the export to a queue\n- Reviewed two pull requests", "- Write the retry test\n- Pair on the login page", "None"],
    [1, "Fixed the wrong time zone in reports", "- Move the export to a queue\n- Review pull requests", "Waiting for the staging database"],
    [4, "- Planned the next two weeks\n- Cleaned up old feature flags", "Find out why reports show the wrong day", "None"],
    [5, "Read the incident notes", "Plan the next two weeks with the team", "No access to the dashboard yet"],
  ].map(([daysAgo, whatIdidLastWorkday, whatIWillDoToday, blockers]) => {
    const date = dateOnly(-daysAgo);
    const [year, month, day] = date.split("-").map(Number);
    return {
      id: `eden-task-${date}`,
      title: `TASKS ${month}-${day}-${year % 100}`,
      date,
      whatIdidLastWorkday,
      whatIWillDoToday,
      blockers,
      notes: "",
      createdAt: iso(daysAgo),
      updatedAt: iso(daysAgo),
    };
  });

  const todos = [
    ["Reply to the landlord about the window", false],
    ["Buy AA batteries", false],
    ["Send the invoice for November", false],
    ["Book the dentist, any morning in January works", false],
    ["Water the plants", true],
    ["Back up the phone photos before clearing storage", false],
    ["Return the library books", true],
    ["Renew the domain", false],
  ].map(([text, completed], i) => ({ id: newId(), text, completed, createdAt: iso(i / 4) }));

  const at = (daysFromNow, hour) => {
    const d = new Date(now + daysFromNow * DAY);
    d.setHours(hour, 0, 0, 0);
    return d;
  };
  const calendarNotes = [
    { title: "Dentist", body: "Bring the old X-rays.", date: dateOnly(3), reminderAt: at(3, 9) },
    { title: "Rent due", body: "", date: dateOnly(5), isWholeDay: true },
    { title: "Dinner with the climbing group", body: "Table under *Reyes*.", date: dateOnly(1), reminderAt: at(1, 18) },
    { title: "Laundry", body: "", date: dateOnly(0) },
    { title: "Water filter change", body: "Every 90 days.", date: dateOnly(12), isWholeDay: true },
    { title: "Ferry at 6:40", body: "Gate 2.", date: dateOnly(-4) },
  ].map((n) => ({
    reminderAt: null,
    reminderInterval: "once",
    reminderSent: false,
    isWholeDay: false,
    createdAt: new Date(now),
    ...n,
  }));

  const jobApplications = [
    ["Northwind Labs", "Frontend developer", 2, "interview", 1, ["Recruiter call", "Take-home task", "Panel interview"]],
    ["Harbor & Pine", "Junior web developer", 5, "applied", 2, []],
    ["Quiet Systems", "Full-stack developer", 9, "screening", 3, ["Online test"]],
    ["Lumen Studio", "React developer", 14, "rejected", null, ["Recruiter call"]],
    ["Paperboat", "UI engineer", 18, "offer", 4, ["Recruiter call", "Technical interview", "Offer letter"]],
    ["Granite Works", "Node.js developer", 23, "ghosted", null, []],
    ["Field Notes Co", "Software engineer intern", 30, "viewed", null, []],
  ].map(([company, position, daysAgo, status, preferredRank, stages]) => ({
    id: newId(),
    company,
    position,
    dateApplied: dateOnly(-daysAgo),
    preferredRank,
    status,
    link: "https://example.com/careers/a-rather-long-job-posting-url?ref=sample",
    reference: "",
    notes: status === "interview" ? "Asked about accessibility work. Prepare one example." : "",
    stages: stages.map((title) => ({ id: newId(), title })),
    createdAt: iso(daysAgo),
    updatedAt: iso(daysAgo),
  }));

  const pictures = ["sample", "cld-sample", "cld-sample-2", "cld-sample-3", "cld-sample-4", "cld-sample-5"];
  const palettes = [
    [["#7A4B2A", 34], ["#D9C7A3", 28], ["#2F4A2B", 22]],
    [["#C94F3D", 40], ["#F1E4D3", 30], ["#3B2A26", 15]],
    [["#2E6F95", 38], ["#CFE3EE", 31], ["#12303F", 17]],
  ];
  const names = [
    [["brown", 40], ["green", 25]],
    [["red", 45], ["white", 30]],
    [["blue", 55], ["cyan", 20]],
  ];
  const picture = (i) => ({
    public_id: pictures[i % pictures.length],
    secure_url: `https://res.cloudinary.com/demo/image/upload/${pictures[i % pictures.length]}.jpg`,
    colors: palettes[i % palettes.length],
    predominant: names[i % names.length],
  });
  const igPosts = Array.from({ length: 12 }, (_, i) => ({
    url: `https://www.instagram.com/p/sample${i}/`,
    id: newId(),
    postID: 1000 + i,
    caption: `Sample caption ${i + 1}`,
    likesCount: 1200 + i * 137,
    ownerUsername: i % 2 ? "sample.studio" : "sample.garden",
    createdAt: iso(i),
    cloudinaryPics: Array.from({ length: 1 + (i % 3) }, (_, n) => picture(i + n)),
  }));

  return {
    tables: {
      edenEntries,
      sections,
      notes,
      todos,
      jobApplications,
      igPosts,
      settings: [
        {
          id: "SETTINGS",
          rainbowSpeed: 0.05,
          rainbow: false,
          matrixspeed: 67,
          textColor: "#00dfc8",
          trailOpacity: 0.5,
          backgroundColor: "#0b0f12",
        },
      ],
      user: [
        {
          id: newId(),
          code: passkeyHash,
          igUsernames: [
            { autoIncrement: 1, igUsername: "sample.studio" },
            { autoIncrement: 2, igUsername: "sample.garden" },
          ],
        },
      ],
    },
    calendarNotes,
    vault: {
      "README.md": "# Sample vault\n\nFixture files for local development.\n\n- [[Garden-Planner/_index]]\n- [[Home-Server/_index]]\n",
      "Garden-Planner/_index.md": "---\nproject: Garden-Planner\nstatus: active\ntags: [project]\n---\n\n# Garden planner\n\nSmall app that says what to plant this week.\n\n## Current focus\n\nFrost dates per region. See [[Garden-Planner/decisions/0001-static-data]].\n",
      "Garden-Planner/decisions/0001-static-data.md": "# 0001: Ship the plant list as static data\n\n## Decision\n\nBundle the list. It changes twice a year.\n\n## Consequences\n\n- No server\n- Updates need a release\n",
      "Garden-Planner/progress/2026-12-20.md": "# 2026-12-20\n\n- Imported 140 plants\n- Fixed the sort order for *Allium*\n",
      "Home-Server/_index.md": "# Home server\n\n| Service | Port |\n| --- | --- |\n| files | 8080 |\n| photos | 8081 |\n\n```bash\nsystemctl --user status photos\n```\n",
      "Home-Server/runbooks/restore-backup.md": "# Restore a backup\n\n1. Stop the service\n2. Copy the newest snapshot\n3. Start the service and check the log\n",
    },
  };
}

module.exports = { build };
