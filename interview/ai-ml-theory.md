# AI/ML interview theory notes

Read a topic, answer the interview questions in chat, then revise from these notes before the interview. Topics are added one at a time.

## 1. ML fundamentals

### What machine learning is

A model learns a function from data instead of following hand-written rules. The model's **parameters** (weights) start random; **training** adjusts them to reduce a **loss** on training data. The real goal is **generalization**: good predictions on data the model has never seen.

### Types of learning

| Type            | Data                             | Examples                                                        |
| --------------- | -------------------------------- | --------------------------------------------------------------- |
| Supervised      | Inputs with labels               | Regression (predict a number), classification (predict a class) |
| Unsupervised    | Inputs only                      | Clustering (k-means), dimensionality reduction (PCA)            |
| Self-supervised | Labels made from the data itself | Predict the next token: how LLMs are pretrained                 |
| Reinforcement   | Actions and rewards              | Game-playing agents; RLHF for aligning LLMs                     |

### Train, validation and test splits

- **Train:** the model learns its parameters here.
- **Validation:** you compare models and tune hyperparameters (learning rate, depth, regularization) here.
- **Test:** used once, at the end, for an honest estimate. Tuning on it makes the number optimistic.
- **Cross-validation (k-fold):** with little data, rotate which fold is the validation set and average the scores.
- **Time-based data:** split by time (train on the past, test on the future), never randomly.
- **Data leakage:** information the model wouldn't have in production sneaks into training. Examples: normalizing with statistics from the whole dataset, the same user in train and test, a feature that is only filled in after the outcome happens. Leakage gives great offline scores and bad production results.

### Overfitting, underfitting and the bias-variance trade-off

| Problem      | Training error | Validation error | Cause                              | Fixes                                                                           |
| ------------ | -------------- | ---------------- | ---------------------------------- | ------------------------------------------------------------------------------- |
| Underfitting | High           | High             | High **bias**: model too simple    | Bigger model, better features, train longer, less regularization                |
| Overfitting  | Low            | High             | High **variance**: memorizes noise | More data, regularization, simpler model, dropout, early stopping, augmentation |

Expected error = bias² + variance + irreducible noise. Making a model more flexible lowers bias and raises variance; the best model balances them. **Learning curves** (training and validation error as data or training time grows) show which problem you have.

### Regularization

- **L2 (ridge, weight decay):** adds the sum of squared weights to the loss. Shrinks all weights smoothly; rarely makes them exactly zero.
- **L1 (lasso):** adds the sum of absolute weights. Pushes some weights to exactly zero, so it also selects features.
- **Others:** dropout, early stopping, data augmentation.

### Loss functions

- **Regression:** mean squared error (MSE) punishes large errors heavily, so it's sensitive to outliers; mean absolute error (MAE) is more robust.
- **Classification:** cross-entropy (log loss) on predicted probabilities. It punishes confident wrong answers hard. LLMs train with cross-entropy on the next token.
- Accuracy isn't used as a training loss because it isn't differentiable: small weight changes don't change it smoothly, so it gives no gradient.

### Gradient descent

- Update rule: `w = w - learning_rate * gradient_of_loss(w)`. The gradient points uphill, so you step the other way.
- **Learning rate:** too high and training oscillates or diverges; too low and it's slow or stuck.
- **Batch** (all data per step, slow), **stochastic** (one example, noisy), **mini-batch** (the standard: tens to thousands of examples, efficient on GPUs).
- Improvements like momentum and Adam come in topic 2.

### Classification metrics

Confusion matrix: true positives (TP), false positives (FP), false negatives (FN), true negatives (TN).

| Metric    | Formula         | Question it answers                          | Prefer when                                             |
| --------- | --------------- | -------------------------------------------- | ------------------------------------------------------- |
| Precision | TP / (TP + FP)  | Of everything I flagged, how much was right? | False alarms are costly (spam filter hiding real email) |
| Recall    | TP / (TP + FN)  | Of all real positives, how many did I find?  | Misses are costly (fraud, disease screening)            |
| F1        | 2PR / (P + R)   | One number balancing both                    | You need a single score and classes are imbalanced      |
| Accuracy  | (TP + TN) / all | How often am I right?                        | Only when classes are roughly balanced                  |

- **Imbalance trap:** if 99% of transactions are legitimate, a model that always says "legitimate" is 99% accurate and useless.
- **ROC-AUC:** plots true positive rate against false positive rate across all thresholds. It equals the probability that a random positive gets a higher score than a random negative. 0.5 is random guessing.
- **PR-AUC:** precision-recall curve area; more informative than ROC-AUC when positives are rare.
- **Threshold:** the model outputs a score; where you cut it trades precision against recall, and that's a business decision.
- **Regression metrics:** MAE, RMSE (same units as the target, punishes big errors), R² (share of variance explained).

### Handling class imbalance

Use the right metric first, then: class weights in the loss, resampling (oversample the rare class, undersample the common one), and tuning the decision threshold.

### Likely interview questions

1. What's the difference between the validation set and the test set?
2. Your model has 99% training accuracy and 70% validation accuracy. What's happening and what do you try?
3. Explain the bias-variance trade-off.
4. L1 vs. L2 regularization: what's the practical difference?
5. A fraud model is 99% accurate. Is it good?
6. When would you optimize for precision, and when for recall?
7. What is data leakage? Give an example.
8. Why cross-entropy for classification instead of MSE or accuracy?
