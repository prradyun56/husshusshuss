import pytest

from buckme.llm import regex_sms

CASES = [
    (
        "Credit Alert!\nRs.173.00 credited to HDFC Bank A/c XX1234 on 04-12-26 from VPA *1111@ptyes (UPI 300000000001)",
        {"amount": 17300, "direction": "credit", "merchant": "*1111@ptyes", "ref": "300000000001"},
    ),
    (
        "Debit Alert!\nRs.250.00 debited from HDFC Bank A/c XX1234 on 05-12-26 to VPA paytmqr2222@paytm (UPI 300000000003)",
        {"amount": 25000, "direction": "debit", "merchant": "paytmqr2222@paytm", "ref": "300000000003"},
    ),
    (
        "Sent Rs.10.00\nFrom HDFC Bank A/C *1234\nTo RAVI KUMAR U/G SHOP\nOn 09/12/26\nRef 600000000004\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808",
        {"amount": 1000, "direction": "debit", "merchant": "RAVI KUMAR U/G SHOP", "ref": "600000000004"},
    ),
    (
        "Sent Rs.250.00\nFrom HDFC Bank A/c *1234\nTo SWIGGY\nOn 04/12/26\nRef 400000000002\nNot You?\nCall 18002586161/SMS BLOCK UPI to 7308080808",
        {"amount": 25000, "direction": "debit", "merchant": "SWIGGY", "ref": "400000000002"},
    ),
    (
        "INR 1,250.00 debited from A/c XX99 to Zomato on 01-02 UPI Ref 998877665544",
        {"amount": 125000, "direction": "debit", "merchant": "Zomato", "ref": "998877665544"},
    ),
    (
        "Rs 89 paid to chai.point@okicici via UPI on 05-12. Ref no 512345678901",
        {"amount": 8900, "direction": "debit", "merchant": "chai.point@okicici", "ref": "512345678901"},
    ),
]


@pytest.mark.parametrize("sms,want", CASES)
def test_bank_sms_formats(sms, want):
    got = regex_sms(sms)
    for k, v in want.items():
        assert got[k] == v, (k, got)
