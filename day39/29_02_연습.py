from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.linear_model import LinearRegression
from sklearn.metrics import (
    confusion_matrix,
    mean_absolute_error,
    mean_squared_error,
    r2_score,
    recall_score,
)
from sklearn.model_selection import train_test_split


BASE = Path(__file__).resolve().parent
SENSORS = ['s2', 's3', 's4', 's7', 's11', 's15']
SOUND = ['rms', 'spectral_centroid', 'zero_crossing_rate']
GRADES = ['즉시정비', '계획정비', '정상운영']


def load_csv(*names):
    for folder in (BASE / 'data', BASE, BASE / 'upload'):
        for name in names:
            path = folder / name
            if path.is_file():
                return pd.read_csv(path)
    raise FileNotFoundError(f'파일을 data 폴더 또는 코드와 같은 폴더에 넣어 주세요: {", ".join(names)}')


def load_cmapss():
    return load_csv('cmapss_fd001_sample.csv', '29_cmapss_fd001_sample(1).csv',
                    '29_cmapss_fd001_sample.csv')


def grade_rul(pred):
    return np.select([pred <= 30, pred <= 60], GRADES[:2], default=GRADES[2])


def grade_counts(results):
    return results['정비등급'].value_counts().reindex(GRADES, fill_value=0)


def practice_C1():
    df = load_cmapss()
    X, y = df[SENSORS], df['RUL']
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.30, random_state=42
    )
    reg = LinearRegression().fit(X_train, y_train)
    y_pred = reg.predict(X_test)

    print(f'학습 {len(X_train):,}행 / 평가 {len(X_test):,}행')
    print('첫 5개 예측 RUL:', y_pred[:5].round(2))
    return reg, X_test, y_test, y_pred


def practice_C2(y_test, y_pred):
    errors = y_pred - y_test.to_numpy()
    mae = mean_absolute_error(y_test, y_pred)
    mse = mean_squared_error(y_test, y_pred)
    rmse = mse ** 0.5

    print(f'MAE {mae:.2f} / MSE {mse:.2f} / RMSE {rmse:.2f} / R² {r2_score(y_test, y_pred):.3f}')
    comparison = pd.DataFrame({'실제 RUL': y_test, '예측 RUL': y_pred, '오차': errors})
    print(comparison.head().round(2).to_string(index=False))
    over = int((errors > 0).sum())
    print(f'과대예측 {over:,}건 / 과소예측 {(errors < 0).sum():,}건 / 일치 {(errors == 0).sum():,}건')
    return mae, over


def practice_C3(y_test, y_pred):
    mae = mean_absolute_error(y_test, y_pred)
    pred = np.clip(y_pred, 0, None)
    results = pd.DataFrame({'예측 RUL': pred, '정비등급': grade_rul(pred)}, index=y_test.index)
    print(grade_counts(results).to_string())

    # 교재 예시처럼 예측 RUL이 25에 가까운 측정 행을 선택
    row = results.loc[results['예측 RUL'].sub(25).abs().idxmin()]
    cycles = row['예측 RUL']
    print(f'평가 행 {row.name}의 예측 RUL은 {cycles:.2f}사이클로 {row["정비등급"]} 대상이다. '
          f'MAE를 여유로 반영한 참고 범위는 {max(0, cycles - mae):.2f}~{cycles + mae:.2f}사이클이다. '
          '평균 오차를 적용한 실습용 범위이며, 낮은 쪽을 참고해 점검 순서를 앞당긴다.')


def practice_D1():
    df = load_csv('mimii_features.csv', '29_mimii_features(2).csv',
                  '29_mimii_features(1).csv', '29_mimii_features.csv')
    print(f'MIMII {len(df):,}행 × {df.shape[1]}열 / 설비 ID {df["machine_id"].nunique()}개')
    print('입력 결측 수:', df[SOUND].isna().sum().to_dict())

    iso = IsolationForest(contamination=0.18, random_state=42)
    df['anomaly'] = (iso.fit_predict(df[SOUND]) == -1).astype(int)
    anomalies = df.loc[df['anomaly'].eq(1)]
    n_ab = len(anomalies)
    print(f'이상 측정 {n_ab}건 / 해당 설비 ID {anomalies["machine_id"].nunique()}개')
    print(confusion_matrix(df['label'], df['anomaly'], labels=[0, 1]))
    if n_ab:
        print('이상 판정 중 RMS 상위 3건')
        print(anomalies.nlargest(3, 'rms')[['machine_id', *SOUND]].to_string(index=False))
    return df, n_ab


def practice_D2():
    df = load_cmapss()
    X, y = df[SENSORS], df['failure_soon']
    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.30, random_state=42, stratify=y
    )
    clf = RandomForestClassifier(n_estimators=100, random_state=42).fit(X_train, y_train)
    pred = clf.predict(X_test)
    cm = confusion_matrix(y_test, pred, labels=[0, 1])
    recall = recall_score(y_test, pred, zero_division=0)
    miss = int(cm[1, 0])
    print(cm)
    print(f'고장 임박 재현율 {recall:.2%} / 미탐지 {miss}건 / 오경보 {cm[0, 1]}건')
    return recall, miss


def practice_D3(reg):
    snap = load_csv('cmapss_snapshot.csv', '29_cmapss_snapshot.csv')
    snap['예측 RUL'] = np.clip(reg.predict(snap[SENSORS]), 0, None)
    snap['정비등급'] = grade_rul(snap['예측 RUL'].to_numpy())
    print(grade_counts(snap).to_string())
    return snap


def model_summary(n_ab, recall, miss, snap):
    counts = grade_counts(snap)
    grades = ' / '.join(f'{grade} {count}대' for grade, count in counts.items())
    return pd.DataFrame([
        ('Isolation Forest', 'MIMII 소리', f'이상 {n_ab}건', '이상 소리 재확인'),
        ('Random Forest', 'C-MAPSS 센서 평가 행', f'재현율 {recall:.2%}, 미탐지 {miss}건',
         '정상 판정에도 미탐지 가능'),
        ('Linear Regression', 'C-MAPSS 스냅샷', grades, '예측 RUL 기준 점검 순서'),
    ], columns=['모델', '데이터', '결과', '시사점'])


def practice_D4(n_ab, recall, miss, snap):
    print(model_summary(n_ab, recall, miss, snap).to_string(index=False))
    urgent = snap.loc[snap['정비등급'].eq('즉시정비')].sort_values('예측 RUL')
    print('\n즉시정비 우선순위')
    print(urgent[['unit_id', 'cycle', '예측 RUL']].round(2).to_string(index=False))
    mae = snap.attrs['평가 MAE']
    review = snap.loc[
        snap['정비등급'].ne('즉시정비') & snap['예측 RUL'].sub(mae).le(30)
    ].sort_values('예측 RUL')
    print(f'\n추가 관찰 {len(review)}대 · MAE를 뺀 참고값이 30사이클 이하')
    print(review[['unit_id', '예측 RUL', '정비등급']].round(2).to_string(index=False))
    print(f'임박 미탐지 {miss}건과 RUL 과대예측 {snap.attrs["과대예측 건수"]}건이 있었다. '
          '관찰 대상은 센서 추세와 재측정 결과를 함께 확인한다.')


def practice_D5(n_ab, recall, miss, snap):
    print('정비 판단 리포트')
    print('분석 범위 · MIMII 소리의 이상 탐지, C-MAPSS 센서의 고장 임박 분류와 RUL 추정')
    print(model_summary(n_ab, recall, miss, snap).to_string(index=False))
    print('\n정비 권고 · 즉시정비는 우선 점검, 계획정비는 일정 수립, 정상운영은 정기 관찰')
    print('MIMII와 C-MAPSS는 설비 ID를 공유하지 않아 데이터별 결과를 함께 보고한다.')
    print('스냅샷 등급은 점검 우선순위 예시다. 모델 오차는 C-2의 평가 데이터에서 계산했다.')
    urgent = snap.loc[snap['정비등급'].eq('즉시정비')]
    if urgent.empty:
        print('즉시정비 기준에 해당하는 엔진이 없다.')
        return

    first = urgent.loc[urgent['예측 RUL'].idxmin()]
    mae = snap.attrs['평가 MAE']
    print(f'\n대상 · 엔진 {first["unit_id"]:g}, {first["cycle"]:g}사이클 시점')
    print(f'근거 · 예측 RUL {first["예측 RUL"]:.2f}사이클, 회귀 평가 MAE {mae:.2f}사이클')
    print('판단 · 즉시정비 기준에 해당하며 스냅샷 내 예측 RUL이 가장 낮다.')
    print('조치 · 우선 점검 목록에 등록하고 센서 추세와 현장 점검 결과로 정비 시점을 결정한다.')


if __name__ == '__main__':
    print('\n실습 C-1 · 회귀 학습')
    reg, X_test, y_test, y_pred = practice_C1()
    print('\n실습 C-2 · 회귀 평가')
    mae, over = practice_C2(y_test, y_pred)
    print('\n실습 C-3 · 정비 판단')
    practice_C3(y_test, y_pred)
    print('\n실습 D-1 · 이상탐지')
    df, n_ab = practice_D1()
    print('\n실습 D-2 · 고장 임박 분류')
    recall, miss = practice_D2()
    print('\n실습 D-3 · 스냅샷 예측')
    snap = practice_D3(reg)
    snap.attrs.update({'평가 MAE': mae, '과대예측 건수': over})
    print(f'회귀 평가 MAE {mae:.2f}사이클')
    print('\n실습 D-4 · 종합 해석')
    practice_D4(n_ab, recall, miss, snap)
    print('\n실습 D-5 · 정비 판단 리포트')
    practice_D5(n_ab, recall, miss, snap)
