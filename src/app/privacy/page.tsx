import Link from "next/link";
export default function Privacy() {
  return (
    <main className="content-page account-page">
      <Link href="/">Cast Call</Link>
      <h1>Privacy</h1>
      <p>
        Guest play uses a signed browser cookie. We store a player alias, game
        dates, deadlines, matched performers and scores. Leaderboards display
        your alias unless you choose a public name.
      </p>
      <p>
        Optional accounts store your email, password hash or Google identity,
        and sign-in sessions. We use transactional email for verification and
        recovery. Security controls keep short-lived keyed request counters.
        Movie images may load from TMDB.
      </p>
      <p>
        Guest grants expire after a year without renewal. After the retention
        window, we remove expired grants and unclaimed practice history.
        Official results retain an anonymous player identifier for historical
        rankings. Account settings let you export your data, revoke sessions or
        delete your account. Backup copies expire on the operator’s rotation.
      </p>
      <p>
        With private beta participants’ permission, we use their official game
        records to measure completion, difficulty and return visits. We record
        one marker per completed edition when sharing or clipboard copying
        succeeds. Contact the operator to leave the study.
      </p>
      <p>
        Editors can review submitted disputes and record ranking decisions.
        Include only information needed to identify the credit.
      </p>
      <Link href="/contact">Contact the operator</Link>
    </main>
  );
}
