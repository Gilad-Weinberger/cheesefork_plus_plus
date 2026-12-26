import type { LegalText } from "./types";
import { GRADESCOPE_ENABLED } from "@/shared/gradescope-switch";

const text: LegalText = {
  intro: "ButterKnife puts your Technion classes, deadlines and exams in one calendar. This page says what we keep to do that, why, who else sees it, and how to take it with you or delete it.",
  short: [
    { icon: "key", text: "We never ask for your Technion password and never store it." },
    { icon: "ban", text: "No ads and no selling of data. We count how the site is used without your name, and you can turn that off." },
    { icon: "eye", text: "Your notes, tasks, plans and progress are visible only to you." },
    { icon: "bot", text: "AI gets your data only if you connect it yourself." },
    { icon: "trash", text: "You can download or delete everything from Settings, at any time." },
  ],
  sections: [
    {
      id: "who",
      icon: "user",
      title: "Who we are",
      blocks: [
        { p: "ButterKnife is an independent student project. The people responsible for it, and for the database behind it, are:" },
        { contact: true },
        { p: "It isn't a Technion service, and the Technion doesn't run, check or approve it." },
      ],
    },
    {
      id: "collect",
      icon: "database",
      title: "What we collect and why",
      blocks: [
        {
          table: {
            head: ["What", "Details", "Why"],
            rows: [
              ["Account", "Email and display name. With Google sign-in, also your profile picture. If you chose a password, a scrambled (hashed) form of it that can't be read back.", "To open your account and sign you in"],
              ["Preferences", "Language, theme, form of address, semester, up to 3 faculties and the tools you chose", "To show the site the way you want it"],
              ["Connections", "The private calendar links or access keys of the services you connect, encrypted", "To update your deadlines and schedule"],
              ["Studies", "Your courses, assignments, deadlines, lessons, exams, what you submitted, and WeBWorK progress", "To build your calendar and mark what's done"],
              ["What you add", "Status, progress, notes, time estimates, tasks, planned work, changed deadlines, and which course file you picked for an assignment", "To help you plan"],
              ["Feedback", "Features you suggested and their pictures, votes, comments, and your answers to our questions or that you skipped them", "To decide what to build"],
              ["Bug reports", "What you wrote, the pictures you added, the page you were on before and your browser's name and version", "To find the fault and fix it"],
              ["Protection", "A counter by IP address or account, and a record of connecting and disconnecting Moodle", "To stop abuse and look into security problems"],
              ["Usage statistics", "Which pages and features were used and when, under a code instead of your name. See [below](#statistics)", "To see what works, what breaks and what to improve"],
            ],
          },
        },
        { p: "We use your data only for these purposes: running ButterKnife, keeping it safe, fixing faults and improving it." },
        { note: "Notes are free text. Please don't put sensitive details in them, such as health information, passwords or details about other people. The same goes for feature requests, their pictures and comments: other students can see them. In a bug report, check that a screenshot doesn't show something you'd rather keep to yourself.", tone: "info" },
      ],
    },
    {
      id: "choice",
      icon: "sliders",
      title: "Do you have to give it?",
      blocks: [
        { p: "No. No law requires you to give us any information, and it is entirely your choice." },
        { ul: ["Without an email address we can't open an account. You can still look at the public calendar as a guest.", "Each connection is separate and optional. Without it, only the information it brings will be missing.", "You can disconnect a service at any time in Settings → Plugins."] },
      ],
    },
    {
      id: "services",
      icon: "link",
      title: "Services you connect",
      blocks: [
        { p: "We use a service only after you connect it, and only your own account." },
        {
          table: {
            head: ["Service", "What we keep to connect", "What we read"],
            rows: [
              ["Moodle, calendar only", "Your private calendar link", "Assignments and dates"],
              ["Moodle, with submissions", "A Moodle access key", "Your courses and assignments, whether and what you submitted, and the names of the files on a course page"],
              ["CheeseFork", "Your private calendar link", "Lessons and exams"],
              ["grades.cs (GR++)", "Your private calendar link", "Computer Science homework and dates"],
              ["WeBWorK", "Nothing. The Chrome extension reads it in your browser", "Homework sets, dates and your progress"],
              GRADESCOPE_ENABLED
                ? ["Gradescope", "Nothing. The Chrome extension reads it in your browser", "Course names, assignment names, dates and whether you submitted. Grades aren't kept"]
                : ["Gradescope", "Nothing", "Off for now: nothing is read. What was imported earlier is kept until you disconnect it"],
            ],
          },
        },
        { p: "Links and keys are stored in an encrypted vault and shown only partly hidden. Disconnecting deletes our copy right away." },
        { note: "**The Moodle access key** acts as you on Moodle. We use it to read, and to submit homework only when you choose files and press “Yes, submit”. Moodle doesn't let students cancel the key themselves, and changing your Technion password doesn't cancel it. More in the [terms](/terms#moodle).", tone: "warn" },
        { p: "**Reconnecting only the Moodle calendar.** With the Chrome extension, you sign in to Moodle and we get an access key for a moment. We use it once, to ask Moodle for a new calendar link, and don't keep it." },
        { p: "**Files on Moodle.** Homework you submit from here, and course files you open here, only pass through our server on their way. We don't keep the files, and we don't look at them. So that an assignment shows its course files at once, each sync saves a list of them for you: name, size and address on Moodle. If you pick a different file, we remember which one, as a number." },
      ],
    },
    {
      id: "extension",
      icon: "puzzle",
      title: "The Chrome extension",
      blocks: [
        { p: "The extension is optional. It connects services from your own browser, where you're already signed in, so you don't have to copy links." },
        {
          ul: [
            "It opens a site only when you connect, open or refresh ButterKnife. When ButterKnife is closed, it does nothing.",
            "It takes only what appears in the table above and sends it to ButterKnife.",
            "It doesn't read passwords, doesn't copy cookies and doesn't collect your browsing history.",
            "It holds what it found in the browser's temporary memory until ButterKnife picks it up. It keeps no permanent copy.",
          ],
        },
        { p: "The use of information received from Google APIs, and by the extension, adheres to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies), including the Limited Use requirements. The data is used only to provide the features described here. It isn't sold, isn't used for ads or credit checks, and no person reads it unless you ask us to, it's needed for security, or the law requires it." },
      ],
    },
    {
      id: "google",
      icon: "log-in",
      title: "Signing in with Google",
      blocks: [
        { p: "If you sign in with Google, we receive your name, email address and profile picture from Google. We use them only to open your account, sign you in and show your name and picture. We don't get your Google password, and we have no access to your Gmail, Google Drive or Google Calendar." },
        { p: "Your picture is loaded straight from Google, so your browser contacts Google when it's shown. You can remove the access in your [Google account settings](https://myaccount.google.com/connections)." },
      ],
    },
    {
      id: "ai",
      icon: "bot",
      title: "Claude and other AI",
      blocks: [
        { p: "ButterKnife doesn't send your data to any AI model on its own and doesn't train models. You can choose to connect Claude, made by Anthropic, in Settings → Plugins." },
        {
          ul: [
            "**Can:** read your courses, assignments, calendar, progress and notes, and add or edit tasks, planned work, progress and notes.",
            "**Can't:** delete anything, see your password or saved links and keys, or see other students' data.",
            "**What we record:** which action ran, when, and whether it worked. Not what was in it.",
          ],
        },
        { note: "What Claude reads is sent to Anthropic and handled under [Anthropic's own privacy policy](https://www.anthropic.com/legal/privacy). Depending on your settings in Claude, it may be used to train models, and you can turn that off there. Disconnecting stops access right away but doesn't delete what Claude has already read.", tone: "warn" },
      ],
    },
    {
      id: "statistics",
      icon: "eye",
      title: "Usage statistics",
      blocks: [
        { p: "We count how ButterKnife is used, with PostHog. Our server sends the counts, so PostHog puts no script or cookie in your browser and doesn't receive your IP address. PostHog stores them in the United States." },
        {
          ul: [
            "**What is counted:** signing in, pages opened by type (such as “calendar” or “settings”), onboarding steps, connecting a service, planning work, creating a task, changing a status or progress, submitting homework (only the number of files), taking part in feedback, reporting a bug, and actions Claude ran.",
            "**What is never sent:** your name or email, course, assignment and file names, titles, notes, comments, bug reports, pictures, answers, links or keys.",
            "**The code:** your actions are counted under a random-looking code that we make from your account number. PostHog can't tell who it is. We could work it out while your account exists, but don't, unless you ask us to find or delete your data.",
            "**Your choice:** turn it off in Settings → Privacy. Nothing is sent about you from then on, and everything else keeps working.",
          ],
        },
        { p: "Faults in the service, such as an error on our server, are counted without any code." },
      ],
    },
    {
      id: "staff",
      icon: "graduation",
      title: "Lecturers and course staff",
      blocks: [
        { p: "The timetable shows the names of lecturers and teaching assistants. They come from the Technion's public course catalogue, through the open data of the CheeseFork project. We use them only to show who teaches each class. We don't rate staff or build profiles of them." },
        { p: "Text that staff wrote in an assignment is shown only to students who received it through their own connection." },
        { p: "Staff members can ask us to correct or remove their details: [contact us](#contact)." },
      ],
    },
    {
      id: "sharing",
      icon: "users",
      title: "Who sees what",
      blocks: [
        {
          ul: [
            "**Only you:** your notes, tasks, plans, progress, submissions and connections.",
            "**Students in the same course:** the course's assignment names, dates and links. They don't show who they came from.",
            "**Anyone signed in:** feature requests we approved, with their pictures and number of votes and without the name of who wrote them. **Comments on them are shown with your display name.**",
            "**Classmate counts,** such as “12 of 40 have started”, appear only when at least 5 students are counted, and never with names.",
            "**Us:** we can reach the database to run the service, and do so only for a fault, a security problem or a request from you.",
            "**You and us:** your bug reports with their pictures, and your name on them. Other students never see them.",
            "**Us, for feedback:** we see who suggested a feature, and we can remove comments. Answers to our questions are shown to us without a name, but are stored with your account so that each person answers once.",
          ],
        },
        { p: "We don't sell data or give it to advertisers. We hand over data to the authorities only if the law requires it." },
      ],
    },
    {
      id: "where",
      icon: "globe",
      title: "Where the data is",
      blocks: [
        {
          table: {
            head: ["Provider", "What it does", "Where"],
            rows: [
              ["Supabase", "Database, pictures, sign-in and the encrypted vault", "Stored in the European Union"],
              ["Vercel", "Runs the site and its server", "Server in Frankfurt, Germany. Vercel is a US company"],
              ["PostHog", "Usage statistics, unless you turned them off", "Stored in the United States"],
              ["Google", "Sign-in, only if you chose it", "Google's servers around the world"],
              ["Anthropic", "Claude, only if you connected it", "United States and other countries"],
            ],
          },
        },
        { p: "So your data is stored outside Israel. The providers that work for us, Supabase, Vercel and PostHog, may use it only to provide their service to us. They may be able to reach it from other countries, including the United States, for support and security." },
      ],
    },
    {
      id: "retention",
      icon: "clock",
      title: "How long we keep it",
      blocks: [
        {
          table: {
            head: ["What", "How long"],
            rows: [
              ["Account and everything you added", "Until you delete it or your account"],
              ["Feature requests with their pictures, votes and answers", "Until you delete the request, take back the vote or delete your account"],
              ["Comments on feature requests", "Until you or we delete the comment, the request is deleted or you delete your account"],
              ["Bug reports with their pictures", "Until you delete the report or your account"],
              ["Pictures you added but didn't send", "About 2 days"],
              ["Files you submit or open through Moodle", "Not kept"],
              ["The list of course files of each assignment", "Until you disconnect Moodle"],
              ["Notifications", "90 days"],
              ["Links and access keys", "Until you disconnect the service"],
              ["Abuse counters (including IP address)", "About 1 day"],
              ["Copies that prevent an action from running twice", "About 1 day"],
              ["Record of calendar updates", "30 days"],
              ["Usage statistics", "1 year"],
              ["Security record", "Up to 2 years"],
            ],
          },
        },
        { p: "**After you delete your account** everything personal is deleted right away. Three things stay: the course's own assignment names and dates, which aren't linked to you, the usage statistics already collected, under a code that can no longer be traced to you, and the security record. In the security record, connecting and disconnecting Moodle appear with an internal account number, without your name or email." },
        { p: "Our providers also keep short-term technical logs and backups, which can include IP addresses. These are deleted on the providers' own schedule." },
      ],
    },
    {
      id: "security",
      icon: "lock",
      title: "Keeping it safe",
      blocks: [
        {
          ul: [
            "All traffic is encrypted.",
            "Links and access keys are encrypted in a separate vault and never written to our logs.",
            "The database itself checks that each account reaches only its own data, and your browser never talks to it directly.",
            "The sign-in cookies can't be read by scripts on the page.",
          ],
        },
        { p: "No system is perfectly safe. If a security incident affects your data, we'll act to limit it and tell you and the Privacy Protection Authority when the law requires it. Found a weakness? Please [tell us](#contact) before publishing it." },
      ],
    },
    {
      id: "rights",
      icon: "check",
      title: "Your rights",
      blocks: [
        {
          table: {
            head: ["You can", "How"],
            rows: [
              ["See and take your data", "Settings → Privacy → Download my data"],
              ["Correct it", "In the site itself, or by contacting us"],
              ["Turn off usage statistics", "Settings → Privacy → Usage statistics"],
              ["Stop a connection", "Settings → Plugins → Disconnect"],
              ["Delete everything", "Settings → Privacy → Delete account. This can't be undone"],
            ],
          },
        },
        { p: "Under the Israeli Privacy Protection Law you may see the information held about you, and ask to correct or delete it if it's wrong, incomplete, unclear or out of date. You can also [write to us](#contact), and we'll answer within 30 days. We may ask you to show that the account is yours." },
        { p: "If you're not satisfied with our answer, you can contact the [Privacy Protection Authority](https://www.gov.il/en/departments/the_privacy_protection_authority) or go to court." },
      ],
    },
    {
      id: "cookies",
      icon: "cookie",
      title: "Cookies and browser storage",
      blocks: [
        { p: "Only what the site needs to work. No advertising or tracking cookies. The [usage statistics](#statistics) use no cookies or browser storage." },
        {
          table: {
            head: ["Name", "What for", "How long"],
            rows: [
              ["bk_at", "Keeps you signed in", "About 1 hour"],
              ["bk_rt", "Renews the sign-in", "30 days"],
              ["bk_pkce", "Protects Google sign-in", "10 minutes"],
              ["Moodle connection cookie", "Protects connecting Moodle", "10 minutes"],
              ["NEXT_LOCALE", "Remembers your language", "1 year"],
              ["Browser storage", "Theme, layout and the time of the last update", "Until you clear it"],
            ],
          },
        },
      ],
    },
    {
      id: "age",
      icon: "users",
      title: "Under 18",
      blocks: [{ p: "ButterKnife is meant for students aged 16 and over. If you're under 18, use it only with the agreement of a parent or guardian. If we learn that a younger child opened an account, we'll delete it." }],
    },
    {
      id: "technion",
      icon: "landmark",
      title: "The Technion's own policy",
      blocks: [
        { p: "What the Technion itself does with your information, on Moodle and its other sites, is covered by the [Technion's privacy policy](https://www.technion.ac.il/en/privacy-policy/) and not by this page. Nothing here changes the Technion's rules or your duties under them." },
      ],
    },
    {
      id: "changes",
      icon: "refresh",
      title: "Changes to this policy",
      blocks: [
        { p: "We'll post every change here and update the date at the top. If a change matters, such as a new kind of data, a new purpose or a new recipient, we'll announce it on the site at least 14 days ahead, and ask for your consent where the law requires it." },
        { p: "The Hebrew version is the binding one if the two differ." },
      ],
    },
    {
      id: "contact",
      icon: "mail",
      title: "Contact",
      blocks: [{ p: "For questions, requests about your data or a security report:" }, { contact: true }],
    },
  ],
};
export default text;
