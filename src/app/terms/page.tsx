import Link from "next/link";
export default function Terms() {
  return (
    <main className="content-page account-page">
      <Link href="/">Cast Call</Link>
      <h1>Beta terms of use</h1>
      <p>
        Play one official challenge per day. Use your own answers and keep
        account credentials private. Automated play, duplicate official attempts
        and interference with other players can lead to review.
      </p>
      <p>
        Points are frozen for each edition. Operators may correct public
        standings after review. You can submit an answer dispute or appeal from
        the contact page.
      </p>
      <p>
        Beta availability and features may change. Movie credits and artwork are
        supplied through TMDB. This product uses the TMDB API but is not
        endorsed or certified by TMDB.
      </p>
      <Link href="/contact">Contact and appeals</Link>
    </main>
  );
}
