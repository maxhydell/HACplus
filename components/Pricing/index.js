"use client";
import Link from "next/link";
import SectionTitle from "../Common/SectionTitle";

const Pricing = () => (
  <section id="pricing" className="relative z-10 py-16 md:py-20 lg:py-28">
    <div className="container">
      <SectionTitle
        title="HAC+ Premium"
        paragraph="Choose the plan that works for you. Eligible new subscribers can start with a 14-day free trial."
        center
        width="665px"
      />
      <div className="mx-auto mt-10 grid max-w-3xl gap-6 md:grid-cols-2">
        <article className="rounded-2xl border border-stroke bg-white p-7 text-center shadow-three dark:border-white/10 dark:bg-dark">
          <h3 className="text-xl font-bold text-dark dark:text-white">Monthly</h3>
          <p className="my-4 text-4xl font-bold text-dark dark:text-white">$1.99<span className="text-base font-medium text-body-color"> / month</span></p>
          <Link href="/premium" className="inline-flex rounded-lg bg-primary px-7 py-3 font-semibold text-white">View Premium</Link>
        </article>
        <article className="rounded-2xl border-2 border-[#A9C9C0] bg-white p-7 text-center shadow-three dark:bg-dark">
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-[#52756B]">Best value</p>
          <h3 className="text-xl font-bold text-dark dark:text-white">Annual</h3>
          <p className="my-4 text-4xl font-bold text-dark dark:text-white">$11.99<span className="text-base font-medium text-body-color"> / year</span></p>
          <Link href="/premium" className="inline-flex rounded-lg bg-primary px-7 py-3 font-semibold text-white">View Premium</Link>
        </article>
      </div>
    </div>
  </section>
);

export default Pricing;
