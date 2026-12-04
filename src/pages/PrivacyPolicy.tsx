import SEOHead from '../components/SEOHead';

const LAST_UPDATED = { iso: '2026-12-04', label: 'December 4, 2026' };

const CLERK_CONTACT = {
  office: 'Municipal Clerk & Licensing',
  phone: '(555) 123-4567 ext. 110',
  tel: '+15551234567,110',
  email: 'clerks@maplewood.fictionaltown.com',
};

interface PolicyTerm {
  id: string;
  title: string;
  points: string[];
}

const TERMS: PolicyTerm[] = [
  {
    id: 'what-we-collect',
    title: 'What we collect',
    points: [
      'Permit forms: your name, address, phone number, email and project details.',
      '311 service requests: your contact details and the location of the problem.',
      'Chat assistant: the messages you send, and photos only if you choose to send them.',
    ],
  },
  {
    id: 'phone-number',
    title: 'Phone number in chat',
    points: [
      'Giving your phone number is optional. You can always stay anonymous.',
      'It is used only to send you a 6-digit code and recognise you as a returning resident.',
      'It is never used for marketing.',
    ],
  },
  {
    id: 'photos',
    title: 'Photos',
    points: [
      'Sending a photo is optional. Photos can be up to 10 MB.',
      'Photos are used only to handle the report you sent them with.',
    ],
  },
  {
    id: 'your-browser',
    title: 'Your browser',
    points: [
      'The chat saves your session and settings in your browser so a conversation can continue.',
      'If you choose "Save to Phone" in the chat, your number is also saved in this browser. You can remove it at any time by clearing your browser data.',
      'We do not use advertising or tracking cookies.',
    ],
  },
  {
    id: 'sharing',
    title: 'Sharing',
    points: [
      'We share your information only with the Town department handling your request, or where the law requires it.',
      'We never sell your information.',
    ],
  },
  {
    id: 'fees',
    title: 'Fees',
    points: ['The Town does not charge for these services. Your carrier’s standard text-message rates may apply.'],
  },
];

export default function PrivacyPolicy() {
  return (
    <article
      className="space-y-8 max-w-4xl mx-auto bg-white p-6 sm:p-10 rounded-2xl border border-slate-200 shadow-sm"
      data-kb-topic="privacy-policy"
    >
      <SEOHead
        title="Privacy Policy"
        description="How the Town of Maplewood collects, uses and protects personal information on its website, chat assistant and online forms."
        category="Public Documentation"
      />

      <header className="border-b border-slate-200 pb-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-block bg-blue-100 text-blue-800 text-xs font-bold uppercase tracking-wider px-2.5 py-1 rounded">
            Website, Chat &amp; Online Forms
          </div>
          <time dateTime={LAST_UPDATED.iso} className="text-xs text-slate-500 font-mono">
            Last updated: {LAST_UPDATED.label}
          </time>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold font-serif text-slate-900">
          <span aria-hidden="true">🔒 </span>Privacy Policy
        </h1>
        <p className="text-base text-slate-600 leading-relaxed">
          This page explains what personal information the Town of Maplewood collects through this website, and how we use it.
        </p>
      </header>

      <section aria-labelledby="privacy-summary" className="p-5 bg-blue-50 rounded-xl border border-blue-200 space-y-1">
        <h2 id="privacy-summary" className="font-bold text-blue-950 text-base">
          In short
        </h2>
        <p className="text-sm text-blue-900 leading-relaxed">
          We only use your information to provide the service you asked for. We never sell it. You can always stay anonymous in the
          chat.
        </p>
      </section>

      <section aria-labelledby="privacy-terms" className="space-y-4">
        <h2 id="privacy-terms" className="text-2xl font-bold text-slate-900 font-serif">
          Terms &amp; Conditions
        </h2>
        <ol className="space-y-5">
          {TERMS.map((term, index) => (
            <li key={term.id} id={term.id} className="scroll-mt-24">
              <h3 className="font-bold text-slate-900 text-base">
                {index + 1}. {term.title}
              </h3>
              <ul className="mt-1.5 list-disc pl-6 space-y-1 text-sm text-slate-700 leading-relaxed marker:text-slate-400">
                {term.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>

      <section id="your-rights" aria-labelledby="privacy-rights" className="space-y-2">
        <h2 id="privacy-rights" className="text-2xl font-bold text-slate-900 font-serif">
          Your Rights
        </h2>
        <p className="text-sm text-slate-700 leading-relaxed">
          Under the Ontario <cite className="not-italic font-semibold">Municipal Freedom of Information and Protection of Privacy Act</cite>{' '}
          (MFIPPA), you can ask to see the personal information the Town holds about you and ask for it to be corrected.
        </p>
      </section>

      <section
        id="privacy-contact"
        aria-labelledby="privacy-questions"
        className="p-5 bg-slate-50 rounded-xl border border-slate-200 space-y-2"
      >
        <h2 id="privacy-questions" className="font-bold text-slate-900 text-base">
          Questions?
        </h2>
        <address className="not-italic text-sm text-slate-700 space-y-1">
          <div className="font-semibold text-slate-900">{CLERK_CONTACT.office}</div>
          <div>
            <a href={`tel:${CLERK_CONTACT.tel}`} className="font-mono text-blue-900 hover:underline">
              {CLERK_CONTACT.phone}
            </a>
          </div>
          <div>
            <a href={`mailto:${CLERK_CONTACT.email}`} className="font-mono text-blue-900 hover:underline break-all">
              {CLERK_CONTACT.email}
            </a>
          </div>
        </address>
      </section>
    </article>
  );
}
