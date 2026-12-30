"""Local development DEMO seed script for The Hadi Mart.
Clearly separates sample data from production. Never run against production!"""
import sys
from datetime import timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.config import get_settings
from app.core.security import hash_secret, utcnow
from app.db.session import Base, SessionLocal, engine
from app.models.entities import (
    Application,
    Booking,
    CounterOffer,
    HirerProfile,
    Job,
    Notification,
    Report,
    Review,
    User,
    WorkerProfile,
)
from app.models.enums import (
    ApplicationStatus,
    BookingStatus,
    CounterOfferStatus,
    DurationUnit,
    HirerType,
    JobStatus,
    ReportStatus,
    ReportTargetType,
    UserRole,
    UserStatus,
)
from app.services.geo import fuzz_coordinate


def seed() -> None:
    settings = get_settings()
    if settings.is_production:
        raise RuntimeError("Refusing to run demo seed script in production!")

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.query(User).filter(User.phone == "+919000000001").first():
            print("Demo data already seeded. Skipping.")
            return

        # Admin account (internal only — NOT public registration)
        admin = User(
            phone="+919999990001",
            phone_verified=True,
            role=UserRole.ADMIN,
            status=UserStatus.ACTIVE,
            password_hash=hash_secret("Admin@Hadi2026"),
        )
        db.add(admin)

        # Demo Workers (Majdoor)
        w1 = User(phone="+919000000001", phone_verified=True, role=UserRole.WORKER, status=UserStatus.ACTIVE)
        w2 = User(phone="+919000000002", phone_verified=True, role=UserRole.WORKER, status=UserStatus.ACTIVE)
        w3 = User(phone="+919000000003", phone_verified=True, role=UserRole.WORKER, status=UserStatus.ACTIVE)
        db.add_all([w1, w2, w3])
        db.flush()

        db.add_all([
            WorkerProfile(
                user_id=w1.id,
                display_name="Ramesh Kumar",
                work_description="House painting, wall putty, and primer work. Brings own brush and roller.",
                service_area="Sector 18, Noida",
                area_lat=28.5708,
                area_lng=77.3271,
                languages=["Hindi", "English"],
                experience_note="6 years experience",
            ),
            WorkerProfile(
                user_id=w2.id,
                display_name="Sunita Devi",
                work_description="Home shifting help, loading/unloading, and post-renovation cleaning.",
                service_area="Indirapuram, Ghaziabad",
                area_lat=28.6415,
                area_lng=77.3714,
                languages=["Hindi"],
                experience_note="4 years experience",
            ),
            WorkerProfile(
                user_id=w3.id,
                display_name="Imran Ansari",
                work_description="Mason helper (beldari), concrete mixing, bricks, and plaster support.",
                service_area="Laxmi Nagar, Delhi",
                area_lat=28.6304,
                area_lng=77.2773,
                languages=["Hindi", "Urdu"],
                experience_note="8 years experience",
            ),
        ])

        # Demo Individual Hirer
        hi = User(phone="+919000000010", phone_verified=True, role=UserRole.HIRER, status=UserStatus.ACTIVE)
        # Demo Contractor Hirer
        hc = User(phone="+919000000020", phone_verified=True, role=UserRole.HIRER, status=UserStatus.ACTIVE)
        db.add_all([hi, hc])
        db.flush()

        db.add_all([
            HirerProfile(
                user_id=hi.id,
                display_name="Rajesh Sharma (Home)",
                hirer_type=HirerType.INDIVIDUAL,
                service_area="Sector 22, Noida",
                area_lat=28.5844,
                area_lng=77.3411,
            ),
            HirerProfile(
                user_id=hc.id,
                display_name="Shree Ganesh Builders",
                hirer_type=HirerType.CONTRACTOR,
                service_area="Sector 62, Noida",
                area_lat=28.6279,
                area_lng=77.3649,
            ),
        ])

        # Demo Jobs (strictly 7 fields, private exact addresses kept separate!)
        j1 = Job(
            hirer_id=hi.id,
            hirer_type_snapshot=HirerType.INDIVIDUAL,
            title="House painting work (2BHK)",
            description=(
                "Need experienced painter helpers for interior wall priming and 2 coats of emulsion "
                "in a 2BHK flat. Materials and ladders are already at the site. Work starts at 9 AM."
            ),
            workers_required=2,
            positions_remaining=2,
            duration_value=3,
            duration_unit=DurationUnit.DAYS,
            wage_per_day=700,
            approximate_area="Sector 22, Noida",
            approx_lat=fuzz_coordinate(28.5844),
            approx_lng=fuzz_coordinate(77.3411),
            exact_address_private="House 14-B, Block C, Near Mother Dairy, Sector 22, Noida 201301",
            exact_lat_private=28.5844,
            exact_lng_private=77.3411,
            status=JobStatus.OPEN,
            expires_at=utcnow() + timedelta(days=14),
        )
        j2 = Job(
            hirer_id=hi.id,
            hirer_type_snapshot=HirerType.INDIVIDUAL,
            title="Furniture shifting & loading",
            description=(
                "Moving household items (bed, fridge, sofa, 10 boxes) from ground floor to 2nd floor "
                "in the same colony. Trolley available. Direct cash/UPI payment at end of day."
            ),
            workers_required=3,
            positions_remaining=3,
            duration_value=1,
            duration_unit=DurationUnit.DAYS,
            wage_per_day=650,
            approximate_area="Sector 19, Noida",
            approx_lat=fuzz_coordinate(28.5752),
            approx_lng=fuzz_coordinate(77.3285),
            exact_address_private="Flat 204, Green Park Apartments, Block A, Sector 19, Noida",
            exact_lat_private=28.5752,
            exact_lng_private=77.3285,
            status=JobStatus.OPEN,
            expires_at=utcnow() + timedelta(days=12),
        )
        j3 = Job(
            hirer_id=hc.id,
            hirer_type_snapshot=HirerType.CONTRACTOR,
            title="Commercial site brickwork & mortar",
            description=(
                "Bulk requirement for office building boundary wall and concrete curing work. "
                "Fixed Roz Ki Mazdoori paid directly daily after shift ends at 6 PM. Safety helmet provided."
            ),
            workers_required=15,
            positions_remaining=14,
            duration_value=2,
            duration_unit=DurationUnit.WEEKS,
            wage_per_day=750,
            approximate_area="Sector 62, Noida",
            approx_lat=fuzz_coordinate(28.6279),
            approx_lng=fuzz_coordinate(77.3649),
            exact_address_private="Plot 42, Industrial Tech Park, Gate 3, Sector 62, Noida",
            exact_lat_private=28.6279,
            exact_lng_private=77.3649,
            status=JobStatus.OPEN,
            expires_at=utcnow() + timedelta(days=14),
        )
        j4 = Job(
            hirer_id=hc.id,
            hirer_type_snapshot=HirerType.CONTRACTOR,
            title="Warehouse unloading & stacking",
            description=(
                "Unloading cement and tile bags from 3 trucks and stacking inside covered warehouse. "
                "Drinking water tank on site. Fixed wage — apply individually."
            ),
            workers_required=8,
            positions_remaining=8,
            duration_value=6,
            duration_unit=DurationUnit.HOURS,
            wage_per_day=600,
            approximate_area="Vaishali, Ghaziabad",
            approx_lat=fuzz_coordinate(28.6448),
            approx_lng=fuzz_coordinate(77.3396),
            exact_address_private="Godown 7, Logistics Hub, Link Road, Vaishali, Ghaziabad",
            exact_lat_private=28.6448,
            exact_lng_private=77.3396,
            status=JobStatus.OPEN,
            expires_at=utcnow() + timedelta(days=10),
        )
        db.add_all([j1, j2, j3, j4])
        db.flush()

        # One sample pending counteroffer on individual job j1
        app_pending = Application(job_id=j1.id, worker_id=w2.id, status=ApplicationStatus.PENDING)
        db.add(app_pending)
        db.flush()
        db.add(
            CounterOffer(
                application_id=app_pending.id,
                original_wage=700,
                requested_wage=750,
                extras=["CHAI", "DRINKING_WATER"],
                status=CounterOfferStatus.PENDING,
            )
        )

        # One confirmed booking on contractor job j3 (explains positions_remaining=14)
        app_conf = Application(
            job_id=j3.id,
            worker_id=w3.id,
            status=ApplicationStatus.CONFIRMED,
            confirmed_at=utcnow() - timedelta(hours=5),
        )
        db.add(app_conf)
        db.flush()
        db.add(
            Booking(
                job_id=j3.id,
                application_id=app_conf.id,
                worker_id=w3.id,
                hirer_id=hc.id,
                final_wage=750,
                agreed_extras=[],
                status=BookingStatus.CONFIRMED,
                confirmed_at=utcnow() - timedelta(hours=5),
            )
        )

        # One completed booking with a sample review (still < threshold 3 -> shows 'New worker')
        j_done = Job(
            hirer_id=hi.id,
            hirer_type_snapshot=HirerType.INDIVIDUAL,
            title="Terrace cleaning & waterproofing prep",
            description="Cleaned terrace debris and washed surface before waterproofing coat.",
            workers_required=1,
            positions_remaining=0,
            duration_value=1,
            duration_unit=DurationUnit.DAYS,
            wage_per_day=650,
            approximate_area="Sector 22, Noida",
            approx_lat=fuzz_coordinate(28.5844),
            approx_lng=fuzz_coordinate(77.3411),
            exact_address_private="House 14-B, Block C, Sector 22, Noida",
            exact_lat_private=28.5844,
            exact_lng_private=77.3411,
            status=JobStatus.FILLED,
            expires_at=utcnow() + timedelta(days=5),
        )
        db.add(j_done)
        db.flush()
        app_done = Application(
            job_id=j_done.id,
            worker_id=w1.id,
            status=ApplicationStatus.CONFIRMED,
            confirmed_at=utcnow() - timedelta(days=3),
        )
        db.add(app_done)
        db.flush()
        bk_done = Booking(
            job_id=j_done.id,
            application_id=app_done.id,
            worker_id=w1.id,
            hirer_id=hi.id,
            final_wage=650,
            agreed_extras=["CHAI"],
            status=BookingStatus.COMPLETED,
            confirmed_at=utcnow() - timedelta(days=3),
            worker_completed_at=utcnow() - timedelta(days=2),
            hirer_completed_at=utcnow() - timedelta(days=2),
            completed_at=utcnow() - timedelta(days=2),
        )
        db.add(bk_done)
        db.flush()
        db.add(
            Review(
                booking_id=bk_done.id,
                reviewer_id=hi.id,
                reviewee_id=w1.id,
                rating=5,
                tags=["Punctuality", "Work Quality"],
                comment="Reached on time and finished work cleanly.",
            )
        )

        # Sample open report for Admin Console preview
        db.add(
            Report(
                reporter_id=w2.id,
                target_type=ReportTargetType.JOB,
                target_id=j4.id,
                reason="Confirm shift break details",
                details="DEMO SAMPLE REPORT: Listing should mention lunch break duration clearly.",
                status=ReportStatus.OPEN,
            )
        )

        db.add_all([
            Notification(
                user_id=hi.id,
                type="COUNTEROFFER_SENT",
                title="New Bhaav Lagao request",
                body="Sunita Devi requested ₹750/day + Chai, Drinking Water for 'House painting work (2BHK)'.",
                payload={"job_id": j1.id, "application_id": app_pending.id},
            ),
            Notification(
                user_id=w1.id,
                type="NEW_REVIEW",
                title="New Kaam Ki Rating received",
                body="You received a 5-star rating for 'Terrace cleaning & waterproofing prep'.",
                payload={"booking_id": bk_done.id},
            ),
        ])

        db.commit()
        print("DEMO seed complete! Test accounts:")
        print("  Worker (Ramesh):      +91 9000000001 (OTP shown in dev mode)")
        print("  Worker (Sunita):      +91 9000000002")
        print("  Worker (Imran):       +91 9000000003")
        print("  Individual Hirer:     +91 9000000010")
        print("  Contractor Hirer:     +91 9000000020")
        print("  Admin Console Login:  +91 9999990001 / Admin@Hadi2026")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
